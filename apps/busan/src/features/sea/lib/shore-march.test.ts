import { describe, expect, it } from 'vitest'
import { LANDED, marchShore, reachSteps } from './shore-march'

/** 시선 앞 wall에 물가가 가로로 서 있고, 그 앞에서 from~to의 안벽을 aside만큼 옆으로 스쳐 간다 */
const scene = (wall: number, from: number, to: number, aside: number) => (s: number) =>
  Math.min(Math.max(0, wall - s), Math.hypot(s - Math.min(to, Math.max(from, s)), aside))

describe('물가까지 걷기', () => {
  it('트인 바다는 몇 걸음에 건너고 더 읽지 않는다', () => {
    const r = marchShore((s) => Math.max(0, 1500 - s), reachSteps(0))
    expect(r.left).toBeLessThanOrEqual(LANDED)
    expect(r.reads).toBeLessThan(6)
  })

  it('부두의 안벽을 스치는 시선도 건너편 물가에 닿는다', () => {
    for (const aside of [30, 60, 120]) {
      const r = marchShore(scene(1500, 500, 800, aside), reachSteps(0))
      expect(r.left).toBeLessThanOrEqual(LANDED)
      expect(r.s).toBeGreaterThan(1490)
    }
  })

  it('전의 열두 걸음은 그 자리에서 멈춘다', () => {
    expect(marchShore(scene(1500, 500, 800, 30), 12).s).toBeLessThan(1000)
  })
})
