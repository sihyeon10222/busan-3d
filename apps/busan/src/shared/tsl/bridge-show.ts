import { fract, mix, smoothstep, uniform, vec2, vec3, type N } from './tsl'

/** 다리의 경관 조명. 다리를 그리는 재질(landmarks)과 물에 비친 빛(sea)이 같은 색을 내도록 한곳에 둔다. 색과 움직임은 모두 연출이다 */

/** 조명이 흐르는 시계(초) */
export const nightClock = uniform(0)

/** 광안대교 축 좌표: s = 중앙에서 북동쪽으로 잰 거리, n = 해변 쪽 거리(data/processed/bridge_alignment.json) */
export const gwangan = (P: N) => {
  const d = vec2(P.x.sub(4815.07), P.z.negate().sub(3297.16))
  return { s: d.dot(vec2(0.618733, 0.785602)), n: d.dot(vec2(-0.785602, 0.618733)) }
}

/** 천천히 흐르는 색: 푸른빛 - 청록 - 자홍 - 따뜻한 흰빛 */
export const show = (t: N): N => {
  const k = fract(t).mul(4)
  const a = vec3(0.05, 0.25, 1)
  const b = vec3(0.03, 0.75, 0.85)
  const c = vec3(0.9, 0.12, 0.65)
  const d = vec3(1, 0.62, 0.3)
  const step = (from: number) => smoothstep(from, from + 1, k)
  return mix(mix(mix(mix(a, b, step(0)), c, step(1)), d, step(2)), a, step(3))
}

/** 색이 흐르는 빠르기(1/초)와 자리마다의 어긋남(1/m): 광안대교는 축을 따라, 부산항대교는 높이를 따라 흐른다 */
export const FLOW = {
  gwangan: { along: 0.0011, rate: 0.018 },
  harbor: { up: 0.0035, rate: 0.014, from: 0.1 },
} as const
