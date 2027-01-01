import { describe, expect, it } from 'vitest'
import { tilt } from './joystick'

describe('조이스틱의 기울기', () => {
  it('가운데 둘레의 떨림은 0이다', () => {
    expect(tilt(3, -2, 40, 0.14)).toEqual({ x: 0, y: 0 })
    expect(tilt(0, 0, 40, 0.14)).toEqual({ x: 0, y: 0 })
  })

  it('끝까지 밀면 1이고 더 멀리 끌어도 1을 넘지 않는다', () => {
    expect(tilt(40, 0, 40, 0.14).x).toBeCloseTo(1)
    const far = tilt(0, -300, 40, 0.14)
    expect(far.y).toBeCloseTo(-1)
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(1)
  })

  it('떨림 구간을 벗어나면 0에서부터 고르게 커지고 방향을 지킨다', () => {
    const a = tilt(8, 0, 40, 0.14)
    const b = tilt(20, 0, 40, 0.14)
    expect(a.x).toBeGreaterThan(0)
    expect(a.x).toBeLessThan(0.1)
    expect(b.x).toBeGreaterThan(a.x)
    const d = tilt(12, 12, 40, 0.14)
    expect(d.x).toBeCloseTo(d.y)
  })
})
