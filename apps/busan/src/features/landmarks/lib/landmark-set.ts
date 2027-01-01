import { Box3, Frustum, Group, Matrix4, Mesh, MeshBasicNodeMaterial, Vector3, type Material, type PerspectiveCamera } from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import { loadBin, whenOpen } from '../../../shared/lib/loader'
import { warmUp } from '../../../shared/scene/warm-up'
import { positionGeometry, vec3 } from '../../../shared/tsl/tsl'
import { GROUP, buildChunk, type ChunkInfo, type ChunkPart } from './landmark-geometry'

export interface ModelIndex {
  name: string
  /** b판으로 바꾸는 거리(m) */
  near: number
  chunks: Record<string, { a?: ChunkInfo; b?: ChunkInfo }>
}

export interface LandmarkMaterials {
  curtain: Material
  surface: Material
  glass: Material
  foam: Material
  rock: Material
  thinNear: Material
  thinFar: Material
}

interface Chunk {
  model: ModelIndex
  id: string
  box: Box3
  infoB?: ChunkInfo
  far?: Group
  near?: Group
  state: 'idle' | 'loading' | 'failed'
}

/** 실시간 그림자가 닿는 거리보다 조금 멀리까지 그림자를 드리운다. 해가 낮아 화면 밖의 고층도 그림자를 길게 놓는다. */
const CAST_WITHIN = 1500
/** 볼트판, 받침, 지주처럼 작은 덩어리가 그림자를 드리우는 거리 */
const CAST_SMALL_WITHIN = 120
/** 난간과 행어의 그림자는 그림자 그림의 칸보다 가늘어 멀리서는 보이지 않는다. 삼각형은 가장 많아 가까울 때만 드리운다 */
const CAST_THIN_WITHIN = 240
const MAX_LOADING = 3

/**
 * 유리 고층의 층 테와 난간. 도장색 그대로 두면 볕을 받아 유리보다 훨씬 밝은 가로줄이 되고, 1km 밖에서는 탑 전체가 회색으로 뭉개진다.
 * 사진에서 이 테는 유리와 같은 푸른빛을 비춰 옅은 줄로만 읽힌다
 */
const GLASS_TOWERS = new Set(['ipark', 'lct', 'zenith', 'bifc'])
const boxOf = (infos: (ChunkInfo | undefined)[]) => {
  const box = new Box3()
  for (const q of infos) if (q) box.union(new Box3(new Vector3(...q.min), new Vector3(...q.max)))
  return box
}

const castWithin = (group: number) => {
  if (group === GROUP.foam || group === GROUP.glass) return 0
  if (group === GROUP.thin) return CAST_THIN_WITHIN
  if (group === GROUP.small) return CAST_SMALL_WITHIN
  return CAST_WITHIN
}

/**
 * 그림자만 드리우는 재질. 본 화면에서는 모든 정점이 한 점에 모여 아무것도 그리지 않는다.
 * b판은 삼각형이 세 배라 그림자 세 단계에 모두 그리면 무거워서, b판이 켜진 동안에도 그림자는 a판이 드리운다.
 */
const createCasterMaterial = () => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'landmark-caster'
  m.positionNode = vec3(0)
  m.castShadowPositionNode = positionGeometry
  return m
}

/**
 * 랜드마크 조각들. a판은 모두 올려 두고, 가까운 조각만 b판을 받아 갈아 끼운다.
 * b판이 준비될 때까지 a판을 그대로 두므로 바뀌는 동안에도 빈자리가 생기지 않는다.
 */
export class LandmarkSet {
  readonly group = new Group()
  private chunks: Chunk[] = []
  private readonly caster = createCasterMaterial()
  private loading = 0
  private facade?: Material
  /** 타일의 외벽 재질을 기다리는 물체 */
  private waiting: Mesh[] = []
  /** 아직 받지 않은 모델과 그 상자. 화면에 드는 것부터 받는다 */
  private pending: { model: ModelIndex; box: Box3 }[]
  private fetching = 0
  private opened = false
  private frustum = new Frustum()
  private hidden = new Set<string>()

  constructor(
    models: ModelIndex[],
    private materials: LandmarkMaterials,
    private distance: number,
  ) {
    this.group.name = 'landmarks'
    this.pending = models.map((model) => ({ model, box: boxOf(Object.values(model.chunks).flatMap((c) => [c.a, c.b])) }))
    // 첫 화면에 들지 않는 것은 열린 뒤에 받는다(1.9MB)
    whenOpen(() => (this.opened = true))
    this.group.userData.hide = (names: string | string[], on = true) => this.hide(names, on)
  }

  /**
   * 모델을 통째로 끄거나(on = true) 되돌린다. 그림자와 물에 비친 모습도 함께 사라지고, 꺼진 동안에는 b판을 받지 않는다.
   * 기능끼리는 서로 import하지 않으므로 구역은 장면에서 찾아 부른다:
   *   scene.getObjectByName('landmarks')?.userData.hide(['taejongdae_cliff_near', 'taejongdae_skin'], true)
   * 구역의 정밀한 바위가 대신하는 이름은 taejongdae_cliff_near(동 1444~1630, 남 7021~7174), taejongdae_skin(절벽 사이의 땅),
   * 멀리까지 덮을 때는 taejongdae_cliff와 taejongdae_foam이다. 구역이 사라질 때 false로 되돌려야 한다.
   */
  hide(names: string | string[], on = true) {
    for (const n of [names].flat()) {
      if (on) this.hidden.add(n)
      else this.hidden.delete(n)
    }
  }

  get busy() {
    return this.fetching > 0 || this.loading > 0 || this.waiting.length > 0
  }

  /** 외벽 재질은 타일이 쓰는 것을 그대로 빌린다. 새로 만들면 셰이더 조립과 아틀라스가 두 벌이 된다. */
  useFacade(m: Material) {
    if (this.facade) return
    this.facade = m
    for (const q of this.waiting) {
      q.material = q.userData.own = m
      q.visible = true
    }
    this.waiting = []
  }

  get hasFacade() {
    return !!this.facade
  }

  /**
   * 화면에 드는 모델과 화면 안에 그림자를 드리울 만큼 가까운 모델을 받는다. 나머지는 첫 화면이 열린 뒤에 받고,
   * 메모리를 아끼는 기기는 화면에 들 때까지 받지 않는다(GPU에 올라가지 않은 정점은 버릴 수 없어 JS 힙에 35MB가 남는다).
   */
  private request(camera: PerspectiveCamera) {
    if (!this.pending.length) return
    const all = this.opened && !device.leanTiles
    this.frustum.setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    const [now, later] = [[], []] as (typeof this.pending)[]
    for (const p of this.pending) (all || p.box.distanceToPoint(camera.position) < CAST_WITHIN || this.frustum.intersectsBox(p.box) ? now : later).push(p)
    this.pending = later
    for (const { model } of now) void this.loadFar(model)
  }

  private async loadFar(model: ModelIndex) {
    this.fetching++
    try {
      const entries = Object.entries(model.chunks)
      const bin = entries.some(([, c]) => c.a) ? await loadBin(`landmarks/${model.name}_a.bin`) : null
      await Promise.all(
        entries.map(async ([id, c]) => {
          const chunk: Chunk = { model, id, box: boxOf([c.a, c.b]), infoB: c.b, state: 'idle' }
          if (bin && c.a) {
            chunk.far = this.assemble(buildChunk(bin, c.a), c.a, `${model.name}/${id}/a`, false)
            this.group.add(chunk.far)
            // 광안대교 하나가 버퍼 1천 개다. 처음 보이는 프레임에 몰리지 않게 나눠 올린 뒤 넘긴다
            ;(await warmUp(chunk.far, !this.opened))()
          }
          this.chunks.push(chunk)
        }),
      )
    } catch (e) {
      console.error('랜드마크를 불러오지 못함', model.name, e)
    } finally {
      this.fetching--
    }
  }

  private assemble(parts: ChunkPart[], info: ChunkInfo, name: string, near: boolean) {
    const g = new Group()
    g.name = name
    const m = this.materials
    const pick: Record<number, Material> = {
      [GROUP.curtain]: m.curtain,
      [GROUP.surface]: m.surface,
      [GROUP.small]: m.surface,
      [GROUP.glass]: m.glass,
      [GROUP.foam]: m.foam,
      [GROUP.rock]: m.rock,
      [GROUP.thin]: near ? m.thinNear : m.thinFar,
    }
    for (const p of parts) {
      const isFacade = p.group === GROUP.facade
      const mesh = new Mesh(p.geometry, isFacade ? (this.facade ?? m.surface) : pick[p.group])
      if (isFacade && !this.facade) {
        mesh.visible = false
        this.waiting.push(mesh)
      }
      mesh.name = `${name}/${p.group}`
      mesh.scale.setScalar(info.step * 65535)
      mesh.position.set(...info.o)
      mesh.matrixAutoUpdate = false
      mesh.updateMatrix()
      mesh.receiveShadow = true
      mesh.userData.castWithin = castWithin(p.group)
      mesh.userData.own = mesh.material
      mesh.userData.sheen = GLASS_TOWERS.has(name.split('/')[0]) ? 1 : 0
      // 투명한 부재는 바다와 지면을 다 그린 뒤에 섞는다
      if (p.group === GROUP.foam) mesh.renderOrder = 6
      if (p.group === GROUP.thin) mesh.renderOrder = 10
      if (p.group === GROUP.glass) mesh.renderOrder = 12
      g.add(mesh)
    }
    return g
  }

  update(camera: PerspectiveCamera) {
    this.request(camera)
    const eye = camera.position
    for (const c of this.chunks) {
      const off = this.hidden.has(c.model.name)
      if (c.far) c.far.visible = !off
      if (off) {
        if (c.near) c.near.visible = false
        continue
      }
      const d = c.box.distanceToPoint(eye) / this.distance
      const limit = c.model.near * (c.near ? 1.12 : 1)
      // a판이 없는 것(거품)은 멀리서도 b판을 쓴다
      const want = !!c.infoB && (d < limit || (!c.far && d < 3000))
      if (want && !c.near && c.state === 'idle' && this.loading < MAX_LOADING) void this.loadNear(c)
      if (c.near && !want && d > c.model.near * 2.2) {
        this.group.remove(c.near)
        c.near.traverse((o) => (o as Mesh).geometry?.dispose())
        c.near = undefined
      }
      const showNear = !!c.near && want
      if (c.near) c.near.visible = showNear
      for (const o of (c.far?.children ?? []) as Mesh[]) {
        o.castShadow = d < o.userData.castWithin
        o.material = showNear ? this.caster : o.userData.own
        // 외벽 재질을 기다리는 물체는 useFacade가 켠다
        if (!this.waiting.includes(o)) o.visible = !showNear || o.castShadow
      }
    }
  }

  private async loadNear(c: Chunk) {
    c.state = 'loading'
    this.loading++
    try {
      const bin = await loadBin(`landmarks/${c.model.name}_b_${c.id}.bin`)
      c.near = this.assemble(buildChunk(bin, { ...c.infoB!, i: 0 }), c.infoB!, `${c.model.name}/${c.id}/b`, true)
      this.group.add(c.near)
      c.state = 'idle'
    } catch (e) {
      console.error('랜드마크를 불러오지 못함', c.model.name, c.id, e)
      c.state = 'failed'
    } finally {
      this.loading--
    }
  }
}
