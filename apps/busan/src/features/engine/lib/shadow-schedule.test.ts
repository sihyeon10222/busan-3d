import { describe, expect, it } from 'vitest'
import { shouldRedraw, type CascadeState } from './shadow-schedule'

const at = (frame: number, x = 0, turn = 0): CascadeState => ({ frame, eye: [x, 0, 0], ahead: [Math.sin(turn), 0, -Math.cos(turn)], sun: [0, 2000, 0] })

describe('shouldRedraw', () => {
  it('가까운 단계는 매 프레임 그린다', () => {
    expect(shouldRedraw(at(1), at(2), 1, 0, 55)).toBe(true)
  })
  it('가만히 있으면 먼 단계는 정한 간격으로만 그린다', () => {
    let last = at(0)
    let drawn = 0
    for (let f = 1; f <= 30; f++) {
      if (!shouldRedraw(last, at(f), 2, 1, 700)) continue
      last = at(f)
      drawn++
    }
    expect(drawn).toBe(15)
  })
  it('두 단계를 같은 프레임에 그리지 않는다', () => {
    for (let f = 10; f < 20; f++) expect(shouldRedraw(at(f - 1), at(f), 2, 0, 220) && shouldRedraw(at(f - 1), at(f), 2, 1, 700)).toBe(false)
  })
  it('갑자기 옮기거나 크게 돌면 바로 그린다', () => {
    expect(shouldRedraw(at(1), at(2, 40), 2, 1, 700)).toBe(true)
    expect(shouldRedraw(at(1), at(2, 0, 0.05), 2, 1, 700)).toBe(true)
    expect(shouldRedraw(at(1), at(2, 2, 0.005), 2, 1, 700)).toBe(false)
  })
})
