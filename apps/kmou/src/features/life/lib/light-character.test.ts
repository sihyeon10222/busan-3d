import { describe, expect, it } from 'vitest'
import { lit } from './light-character'

/** 한 주기에 켜지는 횟수와 켜져 있는 시간의 몫 */
const watch = (c: { character: string; group: number; period: number }) => {
  let flashes = 0
  let on = 0
  let before = lit(c, -0.01)
  const n = Math.round(c.period * 100)
  for (let i = 0; i < n; i++) {
    const v = lit(c, i / 100)
    if (v > 0.5 && before <= 0.5) flashes++
    if (v > 0.5) on++
    before = v
  }
  return { flashes, share: on / n }
}

describe('등대의 등질', () => {
  it('섬광은 한 주기에 정한 수만큼 번쩍이고 어두운 때가 더 길다', () => {
    const two = watch({ character: 'Fl', group: 2, period: 6 })
    expect(two.flashes).toBe(2)
    expect(two.share).toBeLessThan(0.3)
    expect(watch({ character: 'Fl', group: 3, period: 7 }).flashes).toBe(3)
    expect(watch({ character: 'Fl', group: 1, period: 5 }).flashes).toBe(1)
  })

  it('등명암은 켜진 때와 꺼진 때가 같다', () => {
    const iso = watch({ character: 'Iso', group: 1, period: 4 })
    expect(iso.flashes).toBe(1)
    expect(iso.share).toBeCloseTo(0.5, 1)
  })
})
