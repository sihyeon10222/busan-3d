import { Box3, Frustum, Matrix4, Vector3, type Mesh, type Material, type PerspectiveCamera, type Scene } from 'three/webgpu'
import { cameraPosition, mix, positionWorld, screenCoordinate, uniform, type N } from '../../../shared/tsl/tsl'
import { farthest } from './lod-chunks'

/**
 * 구역의 정밀한 바위에서 도시의 랜드마크 절벽으로 넘어가는 거리(m). 정밀 바위는 원본 화각에 보이는 면만 쪼개 두어 바깥에서 보면
 * 허옇고 찢긴 틈이 드러난다. 하늘에서는 켜와 풀이 그려진 랜드마크가 훨씬 낫다. 걷는 자리에서는 원본에 맞춘 바위가 멀리까지 보여야 하므로
 * 길에 다가갈수록 천천히 늘린다. 화소마다 갈라 섞으므로 날아드는 동안 절벽이 튀지 않는다.
 */
const AIR = { from: 40, to: 70 }
const WALK = { from: 200, to: 250 }
/** 걷는 자리에서 이 거리(m)까지는 WALK, 여기를 벗어나면 AIR */
const APPROACH = { near: 20, far: 85 }

/** air: 하늘에서 내려다보는 정도(0 = 걷는 자리, 1 = 하늘). 숲의 먼 색도 이것을 따른다(grove-material.ts) */
export const blend = { from: uniform(AIR.from), to: uniform(AIR.to), air: uniform(1) }

/** 걷는 자리까지의 거리에 따른 경계 */
export const blendAt = (away: number) => {
  const t = Math.min(1, Math.max(0, (away - APPROACH.near) / (APPROACH.far - APPROACH.near)))
  const k = t * t * (3 - 2 * t)
  return { from: WALK.from + (AIR.from - WALK.from) * k, to: WALK.to + (AIR.to - WALK.to) * k, air: k }
}

/** 화소와 프레임마다 다른 0~1. TRAA가 평균내어 반투명처럼 보인다 */
export const dither = () => {
  const tick = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (frameId % 32) * 5.588)
  const p = screenCoordinate.xy.add(tick)
  return p.x.mul(0.06711056).add(p.y.mul(0.00583715)).fract().mul(52.9829189).fract()
}

/** 이 화소를 정밀 바위가 그릴지. 랜드마크는 같은 값의 반대쪽 화소를 맡아 둘 사이에 구멍이 나지 않는다 */
export const isNearRock = (): N =>
  positionWorld
    .sub(cameraPosition)
    .length()
    .lessThan(mix(blend.from, blend.to, dither()))

/** zone.json에 실린 것(zones/taejongdae.py의 finish) */
export interface CliffInfo {
  /** 구역 상자 [서, 남, 동, 북] */
  bounds: [number, number, number, number]
  /** 걷는 자리의 점들 [동, 북, 높이] */
  paths: [number, number, number][]
  /** 랜드마크마다 형상이 든 칸들 [서, 남, 동, 북, 밑, 위] */
  cliffs: Record<string, [number, number, number, number, number, number][]>
}

type Masked = Material & { maskNode: N | null }

/** 구역 상자 안에서 가까운 랜드마크 절벽을 감추고, 구역이 꺼지면 되돌린다. */
export class CliffBlend {
  private shown = false
  private cells: Map<string, { box: Box3; outside: boolean }[]>
  private frustum = new Frustum()
  private view = new Matrix4()

  constructor(
    private scene: Scene,
    private info: CliffInfo,
  ) {
    const [x0, y0, x1, y1] = info.bounds
    this.cells = new Map(
      Object.entries(info.cliffs).map(([name, list]) => [
        name,
        list.map(([a, b, c, d, lo, hi]) => ({
          // 물에 비친 모습에도 남아야 하므로 물밑으로 뒤집은 만큼 늘려 둔다
          box: new Box3(new Vector3(a, Math.min(lo, -hi), -d), new Vector3(c, hi, -b)),
          outside: a < x0 || b < y0 || c > x1 || d > y1,
        })),
      ]),
    )
  }

  /** 랜드마크는 구역보다 늦게 올 수 있고 가까운 판은 다가가야 생기므로, 새로 생긴 메시를 매번 살핀다 */
  update(camera: PerspectiveCamera) {
    const eye = camera.position
    const away = Math.sqrt(this.info.paths.reduce((m, [x, y, z]) => Math.min(m, (x - eye.x) ** 2 + (y + eye.z) ** 2 + (z - eye.y) ** 2), Infinity))
    const { from, to, air } = blendAt(away)
    blend.from.value = from
    blend.to.value = to
    blend.air.value = air
    this.frustum.setFromProjectionMatrix(
      this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    this.apply((name) => this.cells.get(name)!.some((c) => (c.outside || farthest(c.box, eye) > from) && this.frustum.intersectsBox(c.box)))
  }

  show(on: boolean) {
    this.shown = on
    this.apply(() => true)
  }

  /** wanted: 이 절벽에 정밀 바위보다 먼 화소가 있는지. 없으면 통째로 빼서 삼각형 40만 개를 아낀다 */
  private apply(wanted: (name: string) => boolean) {
    const groups = this.scene.getObjectByName('landmarks')?.children ?? []
    for (const name of this.cells.keys()) {
      const mine = groups.filter((g) => g.name.startsWith(`${name}/`))
      if (!mine.length) continue
      const drawn = !this.shown || wanted(name)
      for (const m of mine.flatMap((g) => g.children as Mesh[])) {
        const rock = m.userData.own as Masked
        rock.userData.zoneBlend ??= this.mask(rock)
        rock.userData.zoneBlend.value = this.shown ? 1 : 0
        if (drawn) m.layers.enable(0)
        else m.layers.disable(0)
        // 그림자는 구역의 껍데기(shadow.bin)가 맡는다. 함께 드리우면 형상이 조금 달라 정밀 바위에 얼룩이 진다
        m.userData.zoneCast ??= m.userData.castWithin
        m.userData.castWithin = this.shown ? 0 : m.userData.zoneCast
      }
    }
  }

  private mask(rock: Masked) {
    const on = uniform(0)
    const [x0, y0, x1, y1] = this.info.bounds
    const p = positionWorld
    const inside = p.x.greaterThan(x0).and(p.x.lessThan(x1)).and(p.z.lessThan(-y0)).and(p.z.greaterThan(-y1))
    rock.maskNode = on.lessThan(0.5).or(inside.not()).or(isNearRock().not())
    rock.needsUpdate = true
    return on
  }
}
