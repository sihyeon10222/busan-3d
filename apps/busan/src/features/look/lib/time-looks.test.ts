import { describe, expect, it } from 'vitest'
import { SKY_LEAST } from './metering'
import { TIME_LOOKS } from './time-looks'

describe('시간대의 값', () => {
  it('늦은 오후만 산그늘을 더 연다', () => {
    const { golden, ...rest } = TIME_LOOKS
    expect(golden.skyLeast).toBeGreaterThan(SKY_LEAST)
    for (const look of Object.values(rest)) expect(look.skyLeast ?? SKY_LEAST).toBe(SKY_LEAST)
  })

  it('늦은 오후의 그늘은 밝아져도 한낮보다 푸르지 않다', () => {
    const { golden, noon } = TIME_LOOKS
    for (const i of [0, 1, 2]) expect(golden.fill[i]).toBeGreaterThan(noon.fill[i])
    expect(golden.fill[2] / golden.fill[0]).toBeLessThanOrEqual(noon.fill[2] / noon.fill[0])
  })
})
