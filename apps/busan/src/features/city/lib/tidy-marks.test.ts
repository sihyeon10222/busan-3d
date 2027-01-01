import { describe, expect, it } from 'vitest'
import { FLOAT, floatOver, isStripe, overlaps, tangled, type Mark } from './tidy-marks'

const stripe = (x: number, z: number, deg = 0): Mark => ({
  x,
  z,
  ux: Math.cos((deg * Math.PI) / 180),
  uz: Math.sin((deg * Math.PI) / 180),
  long: 2.5,
  wide: 0.23,
})

describe('겹친 횡단보도', () => {
  it('나란한 칠은 겹치지 않는다', () => expect(overlaps(stripe(0, 0), stripe(0, 0.95))).toBe(false))
  it('같은 횡단보도는 그대로 둔다', () => expect(tangled(Array.from({ length: 8 }, (_, i) => stripe(0, i))).size).toBe(0))
  it('비스듬히 포개진 둘째 횡단보도의 걸친 칠만 뺀다', () => {
    const first = Array.from({ length: 6 }, (_, i) => stripe(0, i))
    const second = Array.from({ length: 8 }, (_, i) => stripe(3 + i, 2, 90))
    const out = tangled([...first, ...second])
    expect([...out].every((i) => i >= 6)).toBe(true)
    expect(out.has(6 + 7)).toBe(false)
    expect(out.size).toBe(0)
    expect(tangled([...first, ...second.map((m) => ({ ...m, x: m.x - 2 }))]).has(6)).toBe(true)
  })
  it('횡단보도를 가로지르는 정지선을 뺀다', () => {
    const line: Mark = { x: 0, z: 2, ux: 0, uz: 1, long: 6, wide: 0.15 }
    expect(tangled([line, ...Array.from({ length: 5 }, (_, i) => stripe(0, i))]).has(0)).toBe(true)
  })
  it('차로선은 횡단보도가 아니다', () => expect(isStripe({ ...stripe(0, 0), wide: 0.075 })).toBe(false))
})

describe('노면에서 뜬 칠', () => {
  it('가장 가까운 노면에서 잰다', () => expect(floatOver(5, [3, 4.2])).toBeCloseTo(0.8))
  it('노면에 붙은 칠과, 아래로 다른 길이 지나는 칠은 그대로 둔다', () => {
    expect(floatOver(5.02, [5])).toBe(0)
    expect(floatOver(5.02, [5, 1])).toBe(0)
    expect(floatOver(5, [5 - FLOAT.to - 1])).toBe(0)
    expect(floatOver(5, [])).toBe(0)
  })
})
