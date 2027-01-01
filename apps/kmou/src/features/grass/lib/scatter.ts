import { Vector2 } from 'three/webgpu'
import { hash3 } from '../../../shared/tsl/math'
import { COVERS, groundMap, groundUv } from '../../../shared/tsl/ground-map'
import { fract, instanceIndex, int, sin, smoothstep, uniform, uvec3, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { corner, plot, type Layer } from './window'

/** 풀과 낙엽이 함께 읽는 값. 그림자를 그릴 때 cameraPosition은 해의 자리라서 눈을 따로 둔다 */
export const meadow = { eye: uniform(new Vector2()), time: uniform(0), last: uniform(0) }

/** 겹 하나의 자리: 인스턴스 번호에서 세계의 칸을 찾고, 칸마다 정해진 난수로 흩는다 */
export const createScatter = (layer: Layer, seed: number) => {
  const p = plot(layer)
  const first = uniform(new Vector2())
  const eyeY = uniform(0)
  const at = int(instanceIndex)
  const wrap = (v: N, from: N): N => {
    const m = v.sub(from).mod(int(p.side))
    return from.add(m.add(int(p.side)).mod(int(p.side)))
  }
  const cell = vec2(wrap(at.mod(int(p.side)), int(first.x)).toFloat(), wrap(at.div(int(p.side)), int(first.y)).toFloat()).toVar()
  const hash = hash3(uvec3(cell.x.add(65536).toUint(), cell.y.add(65536).toUint(), seed)).toVar()
  return {
    instances: p.side * p.side,
    /** 포기의 자리(세계의 x, z) */
    root: cell.add(hash.xy).mul(p.cell) as N,
    hash: hash as N,
    /** 눈까지의 거리. 높이 나는 동안에는 땅까지의 높이가 더해져 저절로 사라진다 */
    away: (xz: N, y: N): N => vec3(xz.x.sub(meadow.eye.x), y.sub(eyeY), xz.y.sub(meadow.eye.y)).length(),
    /** 멀어지며 하나씩 잦아드는 몫(1 -> 0). 저마다 다른 거리에서 줄어들어 끝나는 줄이 보이지 않는다 */
    fade: (d: N, key: N): N => {
      const end = key.mul(0.6).add(0.4).mul(layer.reach)
      return smoothstep(end.mul(0.6), end, d).oneMinus()
    },
    update(eye: { x: number; y: number; z: number }, ahead: { x: number; z: number }) {
      first.value.set(...corner([eye.x, eye.z], [ahead.x, ahead.z], layer.reach, p))
      eyeY.value = eye.y
    },
  }
}

export type Scatter = ReturnType<typeof createScatter>

/** 땅의 그림을 한 자리에서 읽는다(정점 셰이더) */
export const readGround = (xz: N) => {
  const uv = groundUv(xz)
  const inside = uv.x
    .min(uv.y)
    .min(uv.x.oneMinus())
    .min(uv.y.oneMinus())
    .greaterThan(0.004)
    .and((groundMap.at as N).w.greaterThan(0))
  const tone = groundMap.tone.sample(uv).level(0).toVar()
  const kind = groundMap.kind.sample(uv).level(0).toVar()
  return {
    inside,
    color: tone.rgb as N,
    y: tone.a.add((groundMap.at as N).y) as N,
    cover: int(kind.r.mul(COVERS)) as N,
    /** 재질이 바뀌는 경계까지(m, 멀면 2) */
    edge: kind.g.mul(2) as N,
    /** 갓돌까지(m, 멀면 4) */
    kerb: kind.b.mul(4) as N,
  }
}

/** 한 난수에서 엮이지 않은 다른 난수를 뽑는다 */
export const again = (h: N, k: number): N => fract(sin(h.mul(k).add(k * 0.37)).mul(43758.5453))

/** 바람. 나무의 흔들림(features/vegetation의 sway)과 같은 식과 박자라 풀과 가지가 함께 눕는다 */
export const gust = (xz: N, t: N): N => {
  const phase = xz.x.mul(0.05).add(xz.y.mul(0.037))
  return sin(t.mul(0.9).add(phase))
    .mul(0.6)
    .add(sin(t.mul(2.1).add(phase.mul(2.3))).mul(0.4))
}
export const WIND = [0.85, 0.5] as const
