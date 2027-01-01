import { describe, expect, it } from 'vitest'
import { stepBlNumber } from './math'

describe('stepBlNumber', () => {
  it('보통 경계에서는 smoothstep과 같다', () => {
    expect(stepBlNumber(-1, 0, 2)).toBe(0)
    expect(stepBlNumber(1, 0, 2)).toBe(0.5)
    expect(stepBlNumber(0.5, 0, 2)).toBeCloseTo(0.15625)
    expect(stepBlNumber(3, 0, 2)).toBe(1)
  })

  it('뒤집힌 경계에서는 1에서 0으로 내려간다', () => {
    expect(stepBlNumber(0, 2, 0)).toBe(1)
    expect(stepBlNumber(2, 2, 0)).toBe(0)
    expect(stepBlNumber(0.5, 2, 0)).toBeCloseTo(1 - stepBlNumber(0.5, 0, 2))
  })
})
