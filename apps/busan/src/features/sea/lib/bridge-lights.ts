import { Vector4 } from 'three/webgpu'
import * as TSL from 'three/tsl'
import { FLOW, nightClock, show } from '../../../shared/tsl/bridge-show'
import {
  Fn,
  If,
  abs,
  exp,
  float,
  int,
  log2,
  max,
  min,
  mix,
  pow,
  saturate,
  smoothstep,
  uniform,
  uniformArray,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { cityUv, lampsOn, maps, softCap, world } from '../../../shared/tsl/world'

const { Loop } = TSL as unknown as Record<string, N>

/**
 * 다리의 불빛 줄(sea/bridges.json, scripts/web/bake_shore_lights.py).
 * lines = [동, 남, 동, 남, 빛의 밑 m, 꼭대기 m, 세기, 색이 흐르는 몫], towers = [동, 남, 꼭대기 m]
 */
export interface BridgeFile {
  lines: number[][]
  towers: number[][]
}

/** 선분과 기둥의 상한. 넘으면 뒤의 것을 버린다 */
export const MOST_LINES = 28
export const MOST_TOWERS = 4
/** 두 다리를 가르는 동쪽 좌표(m). 이보다 동쪽이면 광안대교라 색이 축을 따라 흐르고, 서쪽은 부산항대교라 높이마다 다르다 */
const EAST = 2500
/** 가로등의 빛(흰 불빛에 가까운 전구색) */
const WARM = [1, 0.66, 0.34] as const
/** 비친 주탑의 반폭(m)과 세기 */
const TOWER = { half: 13, level: 1.1 } as const
/** 먼 다리의 기둥이 옅어지는 정도(1이면 실제대로 거리에 반비례) */
const FLAT = 0.8
/** 비친 불빛이 화면에서 누르기 시작하는 밝기(노출을 곱한 값) */
const KNEE = 0.5
/** 불빛까지의 사이에서 가리는 것을 살피는 자리(거리의 몫) */
const BETWEEN = [0.12, 0.3, 0.48, 0.66, 0.84]

/** 선분 하나를 벡터 셋으로: (두 끝), (밑, 꼭대기, 세기, 색의 몫), (두 끝의 색 자리, 흐르는 빠르기, 길이) */
export const packLine = (q: readonly number[]): [Vector4, Vector4, Vector4] => {
  const [x0, z0, x1, z1, low, high, level, flow] = q
  const along = (x: number, z: number) => ((x - 4815.07) * 0.618733 + (-z - 3297.16) * 0.785602) * FLOW.gwangan.along
  const east = x0 > EAST
  const up = ((low + high) / 2) * FLOW.harbor.up + FLOW.harbor.from
  return [
    new Vector4(x0, z0, x1, z1),
    new Vector4(low, high, level, flow),
    new Vector4(east ? along(x0, z0) : up, east ? along(x1, z1) : up, east ? FLOW.gwangan.rate : FLOW.harbor.rate, Math.hypot(x1 - x0, z1 - z0)),
  ]
}

/** 밤의 물에 비친 다리의 불빛. 세기 0이면 끈다 */
export class BridgeLights {
  readonly strength = uniform(0)
  private count = uniform(0)
  private towers = uniform(0)
  private lines = uniformArray(Array.from({ length: MOST_LINES * 3 }, () => new Vector4()))
  private posts = uniformArray(Array.from({ length: MOST_TOWERS }, () => new Vector4()))

  /** 자료를 받은 뒤에 채운다. 받지 못하면 비친 불빛 없이 둔다 */
  fill(file: BridgeFile, strength: number) {
    const into = (this.lines as unknown as { array: Vector4[] }).array
    const lines = file.lines.slice(0, MOST_LINES)
    lines.forEach((q, i) => packLine(q).forEach((v, k) => into[i * 3 + k].copy(v)))
    const posts = (this.posts as unknown as { array: Vector4[] }).array
    const towers = file.towers.slice(0, MOST_TOWERS)
    towers.forEach(([x, z, top], i) => posts[i].set(x, z, top, x > EAST ? 0 : 1))
    this.count.value = lines.length
    this.towers.value = towers.length
    this.strength.value = strength
  }

  /**
   * 물의 한 점에서 ahead 쪽으로 바라본 다리들의 불빛 x 비추는 면의 몫. 물가의 불빛(shoreLights)은 거리 그림을 걸어 처음 닿은 뭍에서 멈추므로
   * 바다 위에 뜬 다리를 모른다. 다리는 선분 몇 개뿐이라 시선과 만나는 자리를 바로 셈한다. 그림을 읽지 않아 거리와 높이를 가리지 않는다.
   * aim = 가운데 면이 비추는 기울기, sigma = 면 기울기의 표준편차, dist·pixel = 화소의 크기, seed = 화소마다 다른 잡음
   */
  read({ P, ahead, aim, sigma, mu, dist, pixel, seed }: Record<'P' | 'ahead' | 'aim' | 'sigma' | 'mu' | 'dist' | 'pixel' | 'seed', N>): N {
    return Fn(() => {
      const out = vec3(0).toVar()
      const from = vec2(P.xz).toVar()
      const dir = vec2(ahead).normalize().toVar()
      const at = float(aim).toVar()
      const rough = float(sigma).mul(2).pow(2).toVar()
      const low = float(mu).max(0).toVar()
      const shake = float(seed).sub(0.5).toVar()
      const size = float(pixel).toVar()
      const away = float(dist).toVar()
      const cross = (a: N, b: N): N => a.x.mul(b.y).sub(a.y.mul(b.x))
      /** 기울기 bottom~top의 띠를 비추는 면의 몫 x 프레넬(sky-reflection.ts의 columnShare와 같은 식에 띠의 밑을 더한 것) */
      const share = (bottom: N, top: N): N => {
        const c = bottom.add(top).mul(0.5)
        const h = top.sub(bottom).mul(0.5).toVar()
        const spread = rough.add(h.pow(2)).sqrt().add(0.004).toVar()
        const near = exp(at.sub(c).div(spread).pow(2).mul(-0.5))
        const cos = saturate(low.add(c.min(0.45)).mul(0.5))
        return near.mul(h.div(h.add(spread)).pow(FLAT)).mul(pow(cos.oneMinus(), 5).mul(0.98).add(0.02))
      }
      /**
       * 물에서 불빛까지의 사이에 선 땅과 건물이 가리지 않은 몫. 뭍에 닿았다고 끊으면 낮은 방파제 너머의 높은 다리까지 사라진다.
       * 불빛을 향해 오르는 선의 높이와 그 자리의 꼭대기를 견준다
       */
      const open = (s: N, bottom: N, top: N): N => {
        const seen = float(1).toVar()
        for (const k of BETWEEN) {
          const f = shake.mul(0.12).add(k).toVar()
          const q = from.add(dir.mul(s.mul(f))).toVar()
          const uv = cityUv(vec3(q.x, 0, q.y)).toVar()
          const roof = maps.rooftop.sample(uv).level(0).r.mul(255).mul(0.8)
          const block = maps.terrain.sample(uv).level(0).r.add(roof).sub(2)
          seen.assign(min(seen, saturate(top.mul(f).sub(block).div(top.sub(bottom).mul(f).max(1)))))
        }
        return seen
      }
      If(world.night.mul(this.strength).greaterThan(0.0001), () => {
        Loop({ start: int(0), end: int(this.count), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
          const ends = this.lines.element(i.mul(3)).toVar()
          const e = ends.zw.sub(ends.xy).toVar()
          const q = ends.xy.sub(from).toVar()
          const d = cross(dir, e).toVar()
          const s = cross(q, e).div(d).toVar()
          const t = cross(q, dir).div(d).toVar()
          If(abs(d).greaterThan(0.001).and(s.greaterThan(4)).and(t.greaterThan(0)).and(t.lessThan(1)), () => {
            const v = this.lines.element(i.mul(3).add(1)).toVar()
            const c = this.lines.element(i.mul(3).add(2)).toVar()
            // 등과 행어 사이는 비어 있다. 고르게 칠하면 기둥이 서지 않고 물이 통째로 물든다. 먼 다리는 평균으로 넘어간다
            const wide = s.add(away).mul(size).toVar()
            const lump = maps.noise.sample(vec2(t.mul(c.w).mul(0.11 / 32), i.toFloat().mul(0.37).add(0.11))).level(log2(max(wide.mul(2), 1))).w
            const hue = mix(vec3(...WARM), pale(show(mix(c.x, c.y, t).add(nightClock.mul(c.z)))), v.w)
            out.addAssign(
              hue
                .mul(v.z)
                .mul(pow(lump.mul(2), 3).min(4))
                .mul(share(v.x.div(s), v.y.div(s)))
                .mul(open(s, v.x, v.y)),
            )
          })
        })
        Loop({ start: int(0), end: int(this.towers), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
          const v = this.posts.element(i).toVar()
          const q = v.xy.sub(from).toVar()
          const s = dot2(q, dir).toVar()
          If(s.greaterThan(4), () => {
            // 물결이 옆으로도 조금 흩으므로 먼 기둥은 넓고 옅다
            const half = s.mul(0.012).add(TOWER.half).toVar()
            const on = smoothstep(half.mul(0.4), half, abs(cross(q, dir)))
              .oneMinus()
              .mul(float(TOWER.half).div(half))
            const phase = mix(q.add(from).sub(vec2(4815.07, -3297.16)).dot(vec2(0.618733, -0.785602)).mul(FLOW.gwangan.along), float(0.45), v.w)
            const hue = mix(vec3(0.7, 0.8, 1), pale(show(phase.add(nightClock.mul(FLOW.gwangan.rate)))), 0.6)
            out.addAssign(
              hue
                .mul(on)
                .mul(TOWER.level)
                .mul(share(float(6).div(s), v.z.div(s)))
                .mul(open(s, float(6), v.z)),
            )
          })
        })
        // 해질녘에는 하늘이 물을 밝혀 불빛이 옅다(shoreLights와 같은 배율)
        // 눈높이의 물은 거의 다 되비춰 다리 앞이 흰 판이 된다. 밝은 곳만 누른다
        out.assign(softCap(out.mul(lampsOn.min(1.4).mul(this.strength)), KNEE))
      })
      return out
    })()
  }
}

/** 물에 번진 경관 조명은 가로등의 흰빛과 섞여 다리보다 옅다. 짙은 색 그대로 비추면 물이 무지개가 된다 */
const pale = (c: N): N => mix(vec3(0.5, 0.56, 0.66), c, 0.62)

const dot2 = (a: N, b: N): N => a.x.mul(b.x).add(a.y.mul(b.y))
