import { describe, expect, it } from 'vitest'
import { Turnout, type Seen } from './turnout'

const dice = () => {
  let seed = 7
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}
const shown = (t: Turnout) => t.here.reduce((n, v) => n + (v > 0 ? 1 : 0), 0)

describe('드나듦', () => {
  it('첫 화면은 바로 채운다', () => {
    const t = new Turnout(10, dice())
    t.update(0.016, 0, 10, () => 'near')
    expect(shown(t)).toBe(10)
  })

  it('밤이 되면 멀리 보이는 것도 한꺼번에 사라지지 않는다', () => {
    const t = new Turnout(60, dice())
    t.update(0.016, 0, 60, () => 'far')
    let most = 0
    let night = 0
    for (let i = 0; i < 900; i++) {
      const before = shown(t)
      night = Math.min(1, night + 0.011)
      t.update(1 / 60, night, night > 0.5 ? 20 : 60, () => 'far')
      most = Math.max(most, before - shown(t))
    }
    expect(shown(t)).toBe(20)
    expect(most).toBeLessThan(4)
  })

  it('가까이 보이는 것은 눈에서 벗어난 뒤에 바뀐다', () => {
    const t = new Turnout(2, dice())
    let view: Seen = 'near'
    t.update(0.016, 0, 2, () => view)
    for (let i = 0; i < 2000; i++) t.update(1 / 60, Math.min(1, i * 0.01), 0, () => view)
    expect(shown(t)).toBe(2)
    view = 'hidden'
    t.update(1 / 60, 1, 0, () => view)
    expect(shown(t)).toBe(0)
  })

  it('시간대를 바로 옮기면 바로 맞춘다', () => {
    const t = new Turnout(5, dice())
    t.update(0.016, 0, 5, () => 'near')
    t.update(0.016, 1, 1, () => 'near')
    expect([...t.here]).toEqual([1, 0, 0, 0, 0])
  })
})
