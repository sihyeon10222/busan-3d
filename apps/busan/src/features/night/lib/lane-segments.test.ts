import { describe, expect, it } from 'vitest'
import { SEGMENT, laneSegments } from './lane-segments'

const lane = (points: [number, number, number][], v: number, gap = 40) => ({
  pts: points.flat(),
  speed: points.map(() => v),
  count: [points.length],
  gap: [gap],
})

describe('laneSegments', () => {
  it('곧은 차로는 90m쯤의 구간으로 줄고 길이가 그대로다', () => {
    const line = Array.from({ length: 101 }, (_, i) => [100 + i * 4, 5, 200] as [number, number, number])
    const [b, ...rest] = laneSegments(lane(line, 14))
    expect(rest).toHaveLength(0)
    expect(b.count).toBe(5)
    // 앞 구간의 끝이 다음 구간의 시작이다
    for (let i = 1; i < b.count; i++) {
      for (let c = 0; c < 4; c++) expect(b.data[i * SEGMENT + c]).toBeCloseTo(b.data[(i - 1) * SEGMENT + 4 + c], 3)
    }
    expect(b.data[(b.count - 1) * SEGMENT + 7]).toBeCloseTo(400, 3)
  })

  it('굽은 곳에서 구간을 나눈다', () => {
    const line = [0, 1, 2, 3].map((i) => [100 + i * 4, 0, 100] as [number, number, number]).concat([1, 2, 3].map((i) => [112, 0, 100 + i * 4]))
    const [b] = laneSegments(lane(line, 14))
    expect(b.count).toBe(2)
    expect([b.data[4], b.data[6]]).toEqual([112, 100])
  })

  it('느린 골목은 넣지 않고 묶음은 3km마다 나뉜다', () => {
    expect(
      laneSegments(
        lane(
          [
            [0, 0, 0],
            [50, 0, 0],
          ],
          6,
        ),
      ),
    ).toHaveLength(0)
    const far = laneSegments(
      lane(
        Array.from({ length: 200 }, (_, i) => [2800 + i * 4, 0, -10]),
        14,
      ),
    )
    expect(far.map((b) => [b.x, b.z])).toEqual([
      [0, -3000],
      [3000, -3000],
    ])
  })
})
