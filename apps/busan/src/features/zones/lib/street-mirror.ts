import { DataTexture, LinearFilter, RedFormat, UnsignedByteType } from 'three/webgpu'
import { loadPixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import {
  Fn,
  asin,
  atan,
  cameraPosition,
  float,
  floor,
  max,
  mix,
  normalize,
  pmremTexture,
  positionWorld,
  saturate,
  smoothstep,
  texture,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { normalWorldGeometry, vec4 } from './nodes'
import { patient } from './patient'
import type { ZoneLight } from './zone-light'

const COLS = 8
const ROWS = 4

/**
 * 거리의 바닥에서 둘러본 지평선(scripts/web/zones/nampo.py의 horizon). 방위 서른둘마다 건물과 산이 어디까지 하늘을 가리는지 담은 그림이다.
 * 구역의 하늘빛 부피는 방향이 셋뿐이라 "길 끝의 좁은 하늘"을 모른다. 젖은 돌길의 인상은 바로 그 하늘이 길게 비치는 데서 온다.
 */
export class StreetMirror {
  private map = texture(blank())
  private loading = true

  /** bounds: 그림이 덮는 상자 [서, 남, 동, 북] */
  constructor(
    path: string,
    private bounds: [number, number, number, number],
    private light: ZoneLight,
  ) {
    void patient(() => loadPixels(path))
      .then((p) => {
        const out = new Uint8Array(p.width * p.height)
        for (let i = 0; i < out.length; i++) out[i] = p.pixels[i * 4]
        ;(this.map as unknown as { value: DataTexture }).value = light.own(dropPixels(red(out, p.width, p.height)))
      })
      // 그림이 없으면 하늘이 모두 막힌 것으로 두어 길이 마른 것처럼 보일 뿐이다
      .catch((e: unknown) => console.error('지평선 그림을 받지 못함', path, e))
      .finally(() => (this.loading = false))
  }

  get busy() {
    return this.loading
  }

  /** 방위 turn(한 바퀴 = 32) 쪽 지평선의 높이각(라디안) */
  private skyline(turn: N): N {
    const [x0, y0, x1, y1] = this.bounds
    const n = COLS * ROWS
    // 칸 사이로 이웃 방위가 새지 않게 가장자리를 조금 비운다
    const u = vec2(positionWorld.x.sub(x0).div(x1 - x0), positionWorld.z.add(y1).div(y1 - y0)).clamp(0.003, 0.997)
    const at = (k: N) => {
      const i = floor(k).mod(n)
      return this.map
        .sample(
          vec2(i.mod(COLS), floor(i.div(COLS)))
            .add(u)
            .div(vec2(COLS, ROWS)),
        )
        .level(0).r
    }
    return mix(at(turn), at(turn.add(1)), turn.fract()).mul(Math.PI / 3)
  }

  /** 바닥이 되비추는 빛. slope는 돌의 기울기(동, 북), f0는 수직으로 볼 때의 반사율 */
  reflection(slope: N, rough: N, f0: N): N {
    return this.seen(vec3(normalWorldGeometry).sub(vec3(slope.x, 0, slope.y.negate())), rough, f0, true)
  }

  /** 법선이 normal인 면이 되비추는 빛. wide면 거친 면이 좌우로 넓게 비추는 몫까지 셈한다(그림을 네 번 더 읽는다) */
  seen(normal: N, rough: N, f0: N, wide = false): N {
    const sky = this.light.sky
    if (!sky) return vec3(0)
    return Fn(() => {
      const n = normalize(normal).toVar()
      const view = normalize(cameraPosition.sub(positionWorld)).toVar()
      const cos = saturate(view.dot(n)).toVar()
      // 거친 돌은 거울 방향보다 위쪽 하늘을 넓게 비춘다. 치우침은 Frostbite의 어림식
      const alpha = rough.mul(rough).toVar()
      const lean = alpha.oneMinus().mul(alpha.oneMinus().sqrt().add(alpha))
      const back = mix(n, n.mul(view.dot(n).mul(2)).sub(view), lean)
      const dir = normalize(vec3(back.x, max(back.y, 0.015), back.z)).toVar()
      const soft = alpha.mul(0.8).add(0.03)
      const turn = atan(dir.z.negate(), dir.x)
        .div(Math.PI * 2)
        .add(1)
        .mul(COLS * ROWS)
        .sub(0.5)
        .toVar()
      const height = asin(dir.y).toVar()
      const past = (edge: N) => smoothstep(edge.sub(soft), edge.add(soft), height)
      // 거친 돌이 비추는 하늘은 좌우로도 넓어, 좁은 길에서는 태반이 건물이다
      const spread = alpha.mul(1.3).mul((COLS * ROWS) / (Math.PI * 2))
      const edge = this.skyline(turn).toVar()
      const middle = past(edge)
      const open = wide
        ? middle
            .mul(0.5)
            .add(past(this.skyline(turn.sub(spread))).mul(0.25))
            .add(past(this.skyline(turn.add(spread))).mul(0.25))
        : middle
      // 지평선 위로 보이는 하늘만 읽는다. 그림은 산과 건물을 몰라 그대로 읽으면 막힌 노을이 섞인다
      const above = normalize(vec3(dir.x, max(dir.y, edge.add(alpha.mul(0.5)).min(1.3).sin()), dir.z))
      // 막힌 쪽에는 그늘진 벽이 비친다. 간판의 색이 바래는 것은 태반이 이 몫이다
      const wall = pmremTexture(sky, vec3(0.05, 1, 0.05).normalize(), float(0.8))
        .mul(this.light.field(positionWorld.add(vec3(0, 0.9, 0))).x)
        .mul(0.32)
      const light = mix(wall, pmremTexture(sky, above, rough), open)
      // 거친 정도에 따른 반사율(Karis의 어림식). 스치는 각에서 크게 는다
      const r = rough
        .mul(vec4(-1, -0.0275, -0.572, 0.022))
        .add(vec4(1, 0.0425, 1.04, -0.04))
        .toVar()
      const a = r.x.mul(r.x).min(cos.mul(-9.28).exp2()).mul(r.x).add(r.y)
      // 원본은 높이 25도 위의 하늘을 푸르게 눌러 두었다(grade.sky). 뭉갠 환경 그림에서는 그 몫이 흐려져 돌길이 누렇게 뜬다
      return light.mul(vec3(0.8, 0.98, 1.16)).mul(f0.mul(a.mul(-1.04).add(r.z)).add(a.mul(1.04).add(r.w)))
    })()
  }
}

const red = (a: Uint8Array<ArrayBuffer>, w: number, h: number) => {
  const t = new DataTexture(a, w, h, RedFormat, UnsignedByteType)
  t.minFilter = t.magFilter = LinearFilter
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}
const blank = () => red(new Uint8Array([255]), 1, 1)
