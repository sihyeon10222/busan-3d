import { describe, expect, it } from 'vitest'
import { ALOFT, PAINT_LOTS, REPAINT, STREET_CHROMA, STREET_REPAINT, paintLot } from './town-tint'

describe('벽색의 갈래', () => {
  it('누적 몫이 늘기만 하고 1에서 끝난다', () => {
    const cuts = PAINT_LOTS.map((p) => p.upTo)
    expect([...cuts].sort((a, b) => a - b)).toEqual(cuts)
    expect(cuts.at(-1)).toBe(1)
  })

  it('난수 어디에나 갈래가 하나 있다', () => {
    for (const r of [0, 0.23, 0.24, 0.5, 0.9, 0.999]) expect(paintLot(r)).toBeGreaterThanOrEqual(0)
    expect(paintLot(0)).toBe(0)
    expect(paintLot(0.999)).toBe(PAINT_LOTS.length - 1)
  })

  it('칠의 휘도가 1에 가까워 건물의 밝기 분포를 바꾸지 않는다', () => {
    for (const { color: c } of PAINT_LOTS) expect(Math.abs(c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722 - 1)).toBeLessThan(0.05)
  })

  it('눈높이의 색은 하늘에서 본 색보다 늘 덜 짙고, 덧칠한 벽돌집은 하늘에서 덧칠한 집 안에 든다', () => {
    for (const k of Object.values(STREET_CHROMA)) expect(k).toBeLessThan(1)
    expect(STREET_REPAINT).toBeLessThan(REPAINT)
    expect(ALOFT.from).toBeLessThan(ALOFT.to)
  })
})
