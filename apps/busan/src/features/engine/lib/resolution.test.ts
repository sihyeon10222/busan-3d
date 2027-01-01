import { describe, expect, it } from 'vitest'
import { CLEAN_SCALES, fitResolution } from './resolution'

describe('fitResolution', () => {
  it('장면이 버퍼의 상한 이상이면 그대로 그린다', () => {
    expect(fitResolution(1, 1)).toEqual({ ratio: 1, scale: 1 })
    expect(fitResolution(2, 1.5)).toEqual({ ratio: 1.5, scale: 1 })
  })

  it('바로 아래에 깨끗한 배율이 있으면 버퍼를 상한에 두고 그 배율로 그린다', () => {
    // 1512x982 창(배율 2)에서 화소 상한 5.2M: 장면 1.871
    expect(fitResolution(1.871, 2)).toEqual({ ratio: 2, scale: 0.85 })
    expect(fitResolution(1.5, 2)).toEqual({ ratio: 2, scale: 0.75 })
    expect(fitResolution(1.1, 2)).toEqual({ ratio: 2, scale: 0.5 })
  })

  it('얼룩이 지는 0.6~0.7은 위의 배율로 올리고 버퍼를 줄인다', () => {
    const r = fitResolution(1.2, 2)
    expect(r.scale).toBe(0.75)
    expect(r.ratio).toBeCloseTo(1.6)
    const q = fitResolution(1.35, 2)
    expect(q.scale).toBe(0.75)
    expect(q.ratio).toBeCloseTo(1.8)
  })

  it('절반보다 낮으면 절반으로 그리고 버퍼를 줄인다', () => {
    const r = fitResolution(0.85, 2)
    expect(r.scale).toBe(0.5)
    expect(r.ratio).toBeCloseTo(1.7)
  })

  it('어떤 값에서도 깨끗한 배율만 내고, 장면의 화소가 바란 것보다 늘지 않는다', () => {
    for (let cap = 0.5; cap <= 3; cap += 0.25)
      for (let want = 0.2; want <= 3.2; want += 0.05) {
        const r = fitResolution(want, cap)
        expect(CLEAN_SCALES).toContain(r.scale)
        expect(r.ratio).toBeLessThanOrEqual(cap + 1e-9)
        expect(r.ratio * r.scale).toBeLessThanOrEqual(Math.min(want, cap) + 1e-9)
        // 내려 쓸 때도 바란 배율의 90% 아래로는 가지 않는다
        expect(r.ratio * r.scale).toBeGreaterThanOrEqual(Math.min(want, cap) * 0.9 - 1e-9)
      }
  })
})
