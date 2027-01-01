import { hash3 } from '../../../shared/tsl/math'
import { floor, fract, min, uint, uvec3, vec2, type N } from '../../../shared/tsl/tsl'

export interface Bond {
  /** 줄과 칸 번호 */
  row: N
  col: N
  /** 돌 안의 자리(m)와 가장 가까운 모서리까지의 거리 */
  fx: N
  fy: N
  edge: N
  /** 돌마다 다른 난수 셋 */
  r: N
}

/** p(m)를 가로 w, 세로 h의 돌로 나눈다. shift는 줄마다 어긋나는 정도(0이면 바둑판), jitter는 줄마다 더 어긋나는 폭(돌 너비의 비율). */
export const bond = (p: N, w: number | N, h: number | N, shift = 0.5, jitter = 0, salt = 3): Bond => {
  const v = p.y.div(h).toVar()
  const row = floor(v).toVar()
  let u = p.x.div(w).add(row.mod(2).mul(shift))
  if (jitter) u = u.add(hash3(uvec3(uint(row.add(65536)), uint(salt), uint(7))).x.mul(jitter))
  u = u.toVar()
  const col = floor(u).toVar()
  const fx = u.sub(col).mul(w).toVar()
  const fy = v.sub(row).mul(h).toVar()
  const ex = min(fx, fx.negate().add(w))
  const ey = min(fy, fy.negate().add(h))
  return { row, col, fx, fy, edge: min(ex, ey).toVar(), r: hash3(uvec3(uint(col.add(65536)), uint(row.add(131072)), uint(salt))).toVar() }
}

/** 칸 난수에서 한 번 더 섞은 값 */
export const another = (r: N): N => fract(r.x.mul(7.13).add(r.z.mul(3.7)))

/** 돌마다 조금 다른 기울기. 멀면 잡음이 되므로 far(0~1)로 줄인다 */
export const tilt = (r: N, amount: number, far: N): N => vec2(r.y, r.z).sub(0.5).mul(amount).mul(far.oneMinus())
