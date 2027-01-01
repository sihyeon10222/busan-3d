import { describe, expect, it } from 'vitest'
import { eveningOf } from './beach-evening'
import { swimwearOf } from './street-wear'
import { emptyBlock } from './tile-points'

const shore = ['shore_walk_a', 'shore_stand_a', 'shore_lie_a', 'shore_dip_a']
const city = ['walk_a', 'walk_b', 'walk_c', 'stand_a', 'stand_b', 'person_a']

describe('밤의 모래밭', () => {
  const b = emptyBlock(5)
  b.proto.set([0, 1, 2, 3, 1])
  b.pos.set([1, 2, 3, 0.5, 4, 2, 6, 0, 7, 2, 9, 0, 10, -0.9, 12, 0, 13, -0.1, 15, 0])
  b.scale.set([12, 0.2, 1, 7])
  const e = eveningOf(b, shore, city)!

  it('걷는 사람과 선 사람만 평상복으로 바꾸고, 물에 든 사람은 뺀다', () => {
    expect(e.count).toBe(2)
    expect(city[e.proto[0]]).toBe('walk_a')
    expect(city[e.proto[1]]).toBe('stand_b')
  })
  it('자리와 걷는 구간은 그대로다', () => {
    expect([...e.pos.subarray(0, 4)]).toEqual([1, 2, 3, 0.5])
    expect(e.scale[0]).toBe(12)
  })
  it('바꿀 사람이 없으면 없다', () => expect(eveningOf(emptyBlock(0), shore, city)).toBeNull())
})

describe('수영복의 색', () => {
  it('가장 밝은 색도 하얗게 뜨지 않는다', () => {
    for (const name of ['shore_walk_a', 'shore_walk_b'])
      for (let i = 0; i <= 100; i++) expect(Math.max(...swimwearOf(name, i / 100, 1)) / 255).toBeLessThan(Math.sqrt(0.63))
  })
  it('남자의 바지는 여자의 수영복과 다른 표에서 고른다', () => expect(swimwearOf('shore_walk_b', 0)).not.toEqual(swimwearOf('shore_walk_a', 0)))
})
