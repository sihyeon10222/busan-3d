import { describe, expect, it, vi } from 'vitest'
import { FOAM, FOAM_CELLS } from './ship-wakes'

// 도시 기능은 불러오는 것만으로 작업자(Worker)를 띄운다
vi.mock('../../city', () => ({ applyCityLight: () => undefined }))

describe('배 물거품의 얼룩', () => {
  it('가장 큰 몫의 무늬가 90m 안에서 되풀이되지 않는다', () => {
    const main = FOAM.reduce((a, b) => (b.share > a.share ? b : a))
    expect(main.size * FOAM_CELLS).toBeGreaterThan(90)
  })

  it('세 겹의 되풀이가 서로 맞물리지 않는다', () => {
    for (const a of FOAM)
      for (const b of FOAM) {
        if (a === b) continue
        const turn = (Math.abs(a.angle - b.angle) * 2) / Math.PI
        expect(Math.abs(turn - Math.round(turn))).toBeGreaterThan(0.05)
      }
  })

  it('몫의 합이 1이라 거품의 양이 그대로다', () => {
    expect(FOAM.reduce((t, f) => t + f.share, 0)).toBeCloseTo(1)
  })
})
