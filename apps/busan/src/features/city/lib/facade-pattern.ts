import { float, floor, min, type N } from '../../../shared/tsl/tsl'

/**
 * 줄무늬(줄눈, 살)가 화소를 덮는 몫(0~1). period마다 폭 width의 줄이 있고, 화소가 덮는 길이가 footprint다.
 * 줄의 적분을 양 끝에서 빼므로 줄이 화소보다 가늘어져도 깜박이지 않고 평균 밝기(width / period)로 넘어간다.
 */
export const stripes = (x: N, period: N | number, width: N | number, footprint: N): N => {
  const p = float(period)
  const w = float(width)
  const covered = (t: N): N => {
    const k = floor(t.div(p))
    return k.mul(w).add(min(t.sub(k.mul(p)), w))
  }
  const span = footprint.max(1e-5)
  return covered(x.add(span.mul(0.5)))
    .sub(covered(x.sub(span.mul(0.5))))
    .div(span)
    .saturate()
}

/** 같은 식의 숫자판(시험용) */
export const stripesNumber = (x: number, period: number, width: number, footprint: number) => {
  const covered = (t: number) => {
    const k = Math.floor(t / period)
    return k * width + Math.min(t - k * period, width)
  }
  const span = Math.max(footprint, 1e-5)
  return Math.min(1, Math.max(0, (covered(x + span / 2) - covered(x - span / 2)) / span))
}
