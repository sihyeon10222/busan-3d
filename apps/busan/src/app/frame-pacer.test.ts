import { describe, expect, it } from 'vitest'
import { FramePacer } from './frame-pacer'

/**
 * 한 장에 cost(ms)가 드는 기기를 주기 period의 화면에서 seconds초 돌린다. 그리는 동안의 신호는 오지 않는다.
 * 그린 장들의 간격을 준다.
 */
const run = (p: FramePacer, cost: (t: number) => number, seconds: number, period = 1000 / 60, from = 0) => {
  const gaps: number[] = []
  let last = from
  let t = from
  let free = 0
  while (t < from + seconds * 1000) {
    t += period
    if (t < free) continue
    if (!p.tick(t)) continue
    gaps.push(t - last)
    last = t
    free = t + cost(t) - 0.01
  }
  return { gaps, end: t }
}
const spread = (gaps: number[]) => new Set(gaps.slice(-60).map((g) => Math.round(g))).size

describe('FramePacer', () => {
  it('넉넉한 기기는 신호마다 그린다', () => {
    const p = new FramePacer()
    const { gaps } = run(p, () => 9, 20)
    expect(p.every).toBe(1)
    expect(gaps.length).toBeGreaterThan(1150)
  })

  it('16.7ms와 33.3ms가 섞이면 30장으로 고르게 그린다', () => {
    const p = new FramePacer()
    let i = 0
    // 세 장에 한 장꼴로 늦는다
    const { gaps } = run(p, () => (i++ % 3 ? 14 : 22), 8)
    expect(p.every).toBe(2)
    expect(spread(gaps)).toBe(1)
  })

  it('30장도 모자라면 더 늦추지 않는다(화질을 낮출 일이다)', () => {
    const p = new FramePacer()
    run(p, () => 45, 20)
    expect(p.every).toBe(2)
  })

  it('가벼워지면 다시 신호마다 그리고, 줄여 봐서 안 되면 점점 드물게 해 본다', () => {
    const p = new FramePacer()
    let i = 0
    const uneven = () => (i++ % 3 ? 14 : 22)
    let t = run(p, uneven, 5).end
    expect(p.every).toBe(2)
    let tries = 0
    let before = p.every
    for (let k = 0; k < 120; k++) {
      t = run(p, uneven, 1, 1000 / 60, t).end
      if (p.every < before) tries++
      before = p.every
    }
    // 10초, 20초, 40초, 80초 뒤
    expect(tries).toBeGreaterThan(0)
    expect(tries).toBeLessThanOrEqual(4)
    run(p, () => 8, 170, 1000 / 60, t)
    expect(p.every).toBe(1)
  })

  it('120Hz 화면에서도 한 장에 드는 시간이 들쭉날쭉하면 지킬 수 있는 간격으로 고른다', () => {
    const at = (light: number, heavy: number) => {
      const p = new FramePacer()
      let i = 0
      const { gaps } = run(p, () => (i++ % 3 ? light : heavy), 19, 1000 / 120)
      return [spread(gaps), Math.round(1000 / gaps.at(-1)!)]
    }
    expect(at(6, 7)).toEqual([1, 120])
    expect(at(7, 12)).toEqual([1, 60])
    expect(at(14, 21)).toEqual([1, 40])
  })

  it('저전력 모드의 30Hz 화면은 신호마다 그린다', () => {
    const p = new FramePacer()
    run(p, () => 12, 20, 1000 / 30)
    expect([p.every, Math.round(p.period)]).toEqual([1, 33])
  })
})
