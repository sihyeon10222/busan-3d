import { describe, expect, it } from 'vitest'
import { LEAN, cellShare, leanShare } from './facade-relief'

describe('비스듬히 본 창의 깊이', () => {
  it('벽과 나란한 시선에서는 접고 정면에서는 그대로 둔다', () => {
    expect(leanShare(0)).toBe(0)
    expect(leanShare(LEAN.flat)).toBe(0)
    expect(leanShare(LEAN.full)).toBe(1)
    expect(leanShare(0.2)).toBeLessThan(leanShare(0.28))
  })

  // 미는 양 = 시선의 기울기 x 깊이 x 몫. 전에는 몫을 화소마다 셈했다
  const before = (d: number, h: number, bay: number) => leanShare(h / Math.hypot(d, h)) * Math.min(1, LEAN.most / 0.25 / (d / h / bay))

  it('벽에서 2m 넘게 떨어지면 전과 같은 깊이로 본다', () => {
    for (const [d, h] of [
      [0, 2],
      [3, 2],
      [4, 3],
      [8, 4],
      [20, 9],
    ]) {
      const { lean, hold } = cellShare([d, 0, h], 3, 3.3)
      expect(lean * hold).toBeCloseTo(before(d, h, 3), 6)
    }
  })

  it('벽에 바싹 붙어도 칸 안의 어느 화소도 상한을 넘겨 밀지 않는다', () => {
    for (const h of [0.3, 0.6, 1, 1.5])
      for (const d of [0, 1, 2, 4, 8]) {
        const bay = 1.4
        const { hold } = cellShare([d, 0, h], bay, 3.3)
        const farEdge = (d + bay / 2) / h / bay
        expect(farEdge * hold * 0.25).toBeLessThanOrEqual(LEAN.most + 0.25 * 0.25 + 1e-6)
      }
  })
})
