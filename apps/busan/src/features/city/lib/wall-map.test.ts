import { describe, expect, it } from 'vitest'
import { WallTile, nearestFree, slide } from './wall-map'

/** 네모 [서, 북, 동, 남]들로 만든 벽 */
const boxes = (...list: [number, number, number, number][]) => {
  const rings = list.flatMap(([w, n, e, s]) => [w, n, e, n, e, s, w, s])
  return [
    new WallTile(
      rings,
      list.map((_, i) => (i + 1) * 4),
      1,
      0,
      0,
    ),
  ]
}
/** 한쪽으로 되풀이해 걷는다 */
const walk = (tiles: WallTile[], from: [number, number], step: [number, number], times: number) => {
  let p = from
  for (let i = 0; i < times; i++) p = slide(tiles, p, [p[0] + step[0], p[1] + step[1]])
  return p
}

describe('걷기를 막는 벽', () => {
  const house = boxes([10, 0, 20, 10])

  it('벽을 뚫지 않고 앞에서 선다', () => {
    const p = walk(house, [5, 5], [0.2, 0], 100)
    expect(p[0]).toBeLessThan(9.7)
    expect(p[0]).toBeGreaterThan(9.5)
  })

  it('비스듬히 부딪히면 벽을 따라 미끄러진다', () => {
    const p = walk(house, [5, 5], [0.1, 0.1], 200)
    expect(p[1]).toBeGreaterThan(10)
    expect(p[0]).toBeGreaterThan(20)
  })

  it('한 프레임에 1.1m를 달려도 얇은 담을 넘지 않는다', () => {
    const p = walk(boxes([10, -50, 10.16, 50]), [5, 0], [1.1, 0], 20)
    expect(p[0]).toBeLessThan(10)
  })

  it('구운 벽 사이 1.04m(실제 1.2m) 골목은 지나간다', () => {
    const lane = boxes([10, -20, 20, 0], [10, 1.04, 20, 20])
    expect(walk(lane, [5, 0.5], [0.2, 0], 120)[0]).toBeGreaterThan(20)
    // 조금 어긋나게 다가가도 모서리를 따라 들어간다
    expect(walk(lane, [5, 0.2], [0.2, 0.01], 160)[0]).toBeGreaterThan(20)
  })

  it('몸이 들어가지 않는 틈에는 들어가지 않는다', () => {
    const p = walk(boxes([10, -20, 20, 0], [10, 0.3, 20, 20]), [5, 0.15], [0.2, 0], 120)
    expect(p[0]).toBeLessThan(10.2)
  })

  it('벽 속에서 시작하면 가까운 빈자리로 옮긴다', () => {
    const p = nearestFree(house, 11, 5, 20)!
    expect(house[0].inside(...p)).toBe(false)
    expect(Math.hypot(p[0] - 11, p[1] - 5)).toBeLessThan(3)
    expect(nearestFree(house, 5, 5, 20)).toEqual([5, 5])
    expect(nearestFree(house, 15, 5, 2)).toBeNull()
  })

  it('안마당에서는 벽에 갇힌 채 걷고, 구멍은 속으로 치지 않는다', () => {
    const ring = [new WallTile([0, 0, 30, 0, 30, 30, 0, 30, 10, 10, 20, 10, 20, 20, 10, 20], [4, 8], 1, 0, 0)]
    expect([ring[0].inside(15, 15), ring[0].inside(5, 15)]).toEqual([false, true])
    expect(walk(ring, [15, 15], [0.3, 0], 60)[0]).toBeLessThan(19.7)
  })
})
