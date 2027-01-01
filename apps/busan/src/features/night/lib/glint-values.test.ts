import { describe, expect, it } from 'vitest'
import { GLINT, grazing, mirrorAt, openAt } from './glint-values'

describe('길바닥에 비친 불빛', () => {
  it('비친 자리는 늘 눈과 불빛 사이에 있고, 번짐의 배율이 클수록 눈에 가깝다', () => {
    const [near, far] = GLINT.stretch
    for (const h of [1.7, 30, 200])
      for (const d of [10, 100, 600]) {
        const at = [near, 1, far].map((s) => mirrorAt(h, 9, d, s))
        expect(at[0]).toBeGreaterThan(0)
        expect(at[0]).toBeLessThan(at[1])
        expect(at[1]).toBeLessThan(at[2])
        expect(at[2]).toBeLessThan(d)
      }
  })
  it('눈높이에서는 길게, 하늘에서는 등 밑에 모인다', () => {
    const length = (h: number) => mirrorAt(h, 9, 100, GLINT.stretch[1]) - mirrorAt(h, 9, 100, GLINT.stretch[0])
    expect(length(1.7)).toBeGreaterThan(40)
    expect(length(300)).toBeLessThan(12)
  })
  it('비스듬할수록 세다', () => {
    expect(grazing(0.05)).toBeGreaterThan(grazing(0.5))
    expect(grazing(1)).toBeCloseTo(0.05)
  })
  it('4비트씩 묶은 트인 거리를 되돌린다', () => {
    const word = 3 | (15 << 4) | (0 << 8) | (9 << 12)
    expect([4, 5, 6, 7].map((k) => openAt(word, k))).toEqual([3, 15, 0, 9])
  })
})
