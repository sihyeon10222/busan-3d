import { mix, normalWorld, smoothstep, uniform, vec3, type N } from '../../../shared/tsl/tsl'

/** 비탈의 풀(끄려면 0) */
export const slopeTurf = uniform(1)

const cosOf = (deg: number) => Math.cos((deg * Math.PI) / 180)

/**
 * 가파른 땅에 풀을 입힌다. 분류하지 못한 땅의 기본값이 콘크리트 부지라, 마을 옆의 비탈이 허연 맨바닥으로 남는다(흰여울, 우암동).
 * built = 12도부터 풀로 바뀌는 바닥(부지, 포장)의 몫, natural = 흙과 풀밭의 몫(군데군데 풀이 든다). n1, n2 = 3m와 0.4m의 잡음
 */
export const turfed = (c: N, built: N, natural: N, n1: N, n2: N): N => {
  const lean = normalWorld.y.add(n1.sub(0.5).mul(0.03))
  const steep = smoothstep(cosOf(21), cosOf(12), lean).oneMinus().mul(built).mul(0.92)
  const patchy = smoothstep(0.35, 0.7, n1.mul(0.6).add(n2.mul(0.4)))
    .mul(smoothstep(cosOf(8), cosOf(2), lean).oneMinus())
    .mul(natural)
    .mul(0.55)
  const grass = mix(vec3(0.052, 0.074, 0.027), vec3(0.118, 0.12, 0.052), n1.mul(0.7).add(n2.mul(0.3))).mul(n2.mul(0.5).add(0.75))
  return mix(c, grass, steep.add(patchy).min(1).mul(slopeTurf))
}
