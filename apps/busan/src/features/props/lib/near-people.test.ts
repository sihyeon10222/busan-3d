import { describe, expect, it } from 'vitest'
import { emptyBlock } from './tile-points'
import { peopleNear, segmentDistance } from './near-people'

describe('segmentDistance', () => {
  it('구간 위의 가장 가까운 점까지 잰다', () => {
    expect(segmentDistance(0, 0, 0, 10, 5, 3)).toBeCloseTo(3)
    expect(segmentDistance(0, 0, 0, 10, 14, 3)).toBeCloseTo(5)
  })
  it('방위는 동쪽에서 북쪽(-z)으로 돈다', () => expect(segmentDistance(0, 0, Math.PI / 2, 10, 0, -10)).toBeCloseTo(0))
})

describe('peopleNear', () => {
  const b = emptyBlock(3)
  b.pos.set([0, 5, 0, 0, 100, 5, 0, 0, 0, 40, 0, 0])
  b.scale.set([20, 0, 1, 0, 20, 0, 1, 0, 20, 0, 1, 0])
  b.proto.set([4, 5, 6])
  it('곧 지나갈 사람까지 담고, 멀거나 높이가 다른 사람은 뺀다', () => {
    const near = peopleNear([b], { x: 25, y: 6.6, z: 2 }, 8)!
    expect([...near.proto]).toEqual([4])
    expect(near.scale[0]).toBe(20)
  })
  it('아무도 없으면 null', () => expect(peopleNear([b], { x: -50, y: 6, z: 0 }, 8)).toBeNull())
})
