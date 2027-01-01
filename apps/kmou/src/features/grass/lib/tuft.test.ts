import { describe, expect, it } from 'vitest'
import type { BufferGeometry } from 'three/webgpu'
import { coneGeometry, pebbleGeometry } from './litter-material'
import { tuftGeometry } from './tuft'

/** 면마다 바깥을 보는지(가운데에서 면까지의 방향과 감는 방향이 같은지) */
const outward = (g: BufferGeometry) => {
  const p = g.getAttribute('position')
  const i = g.index!
  let ok = 0
  for (let k = 0; k < i.count; k += 3) {
    const [a, b, c] = [0, 1, 2].map((q) => [p.getX(i.getX(k + q)), p.getY(i.getX(k + q)), p.getZ(i.getX(k + q))])
    const u = b.map((v, q) => v - a[q])
    const w = c.map((v, q) => v - a[q])
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    if (n.reduce((s, v, q) => s + v * (a[q] + b[q] + c[q]), 0) > 0) ok++
  }
  return ok / (i.count / 3)
}

describe('풀과 떨어진 것의 형상', () => {
  it('줄기마다 끝이 하나로 모이고, 마디 수만큼 삼각형이 는다', () => {
    const g = tuftGeometry(8, 3, 10)
    expect(g.index!.count / 3).toBe(8 * 5)
    const p = g.getAttribute('position')
    const tips = Array.from({ length: p.count }, (_, k) => k).filter((k) => p.getY(k) === 1)
    expect(tips).toHaveLength(8)
    expect(tips.every((k) => p.getX(k) === 0)).toBe(true)
    expect(g.instanceCount).toBe(10)
  })

  it('잔돌과 솔방울의 면은 모두 바깥을 본다', () => {
    expect(outward(pebbleGeometry(1))).toBe(1)
    expect(outward(coneGeometry(1))).toBe(1)
  })
})
