import { Fn, abs, cross, dFdx, dFdy, dot, float, floor, max, normalize, saturate, sign, uint, uvec3, vec3, type N } from './tsl'

/** Blender의 Map Range(Smoothstep). lo > hi인 뒤집힌 경계도 받는다(WGSL smoothstep에서는 정의되지 않음). */
export const stepBl = (x: N, lo: N, hi: N): N => {
  const t = saturate(float(x).sub(lo).div(float(hi).sub(lo)))
  return t.mul(t).mul(float(3).sub(t.mul(2)))
}

/** 뒤집힌 경계까지 정해진 값을 내는지 시험하기 위한 같은 식의 숫자판. */
export const stepBlNumber = (x: number, lo: number, hi: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

/** Blender의 FLOORED_MODULO. */
export const modFloor = (x: N, y: N): N => x.sub(floor(x.div(y)).mul(y))

export const lum = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722))

/** 정수 셋 -> 0~1 난수 셋(pcg3d). 입력이 정수라 보간 오차로 깜박이지 않는다. */
export const hash3: N = Fn(([p]: N[]) => {
  const v = uvec3(p).mul(uint(1664525)).add(uint(1013904223)).toVar()
  v.x.addAssign(v.y.mul(v.z))
  v.y.addAssign(v.z.mul(v.x))
  v.z.addAssign(v.x.mul(v.y))
  v.assign(v.bitXor(v.shiftRight(uvec3(16, 16, 16))))
  v.x.addAssign(v.y.mul(v.z))
  v.y.addAssign(v.z.mul(v.x))
  v.z.addAssign(v.x.mul(v.y))
  return vec3(v).mul(1 / 4294967296)
})

/** 높이(m)로 법선을 흔든다. Blender Bump처럼 세기가 화면 해상도와 무관하다. n, p는 같은 공간. */
export const bump: N = Fn(([h, n, p]: N[]) => {
  const sx = dFdx(p).toVar()
  const sy = dFdy(p).toVar()
  const r1 = cross(sy, n).toVar()
  const r2 = cross(n, sx).toVar()
  const det = dot(sx, r1).toVar()
  const g = r1.mul(dFdx(h)).add(r2.mul(dFdy(h)))
  return normalize(n.mul(max(abs(det), 1e-9)).sub(g.mul(sign(det))))
})
