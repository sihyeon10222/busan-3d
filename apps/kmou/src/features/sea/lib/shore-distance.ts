import { exp, float, type N } from '../../../shared/tsl/tsl'

/**
 * 물가까지 거리의 부호: 물가 가까이는 촘촘하게(9cm), 멀리는 성기게(100m에서 3m) 8비트에 담는다.
 * scripts/bake_shore.py의 LO, HI, BEND와 같은 값이어야 한다(shore-distance.test.ts).
 */
export const SHORE = { lo: -16, hi: 400, bend: 3 }
const LO = Math.asinh(SHORE.lo / SHORE.bend)
const SPAN = Math.asinh(SHORE.hi / SHORE.bend) - LO

/** 그림에서 읽은 값(0~1) -> 물가까지 부호 있는 거리(m, 물이 +) */
export const shoreDistance = (v: N): N => {
  const e = exp(v.mul(SPAN).add(LO)).toVar()
  return e.sub(float(1).div(e)).mul(SHORE.bend / 2)
}

/** 같은 식의 숫자판(시험용) */
export const shoreMeters = (v: number) => {
  const e = Math.exp(v * SPAN + LO)
  return ((e - 1 / e) * SHORE.bend) / 2
}
