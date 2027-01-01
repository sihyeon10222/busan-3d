import { describe, expect, it } from 'vitest'
import { outerFile, pickRing, ringLevel } from './ring-tiles'

const index = {
  tiles: {
    x05_y06: { lods: 'acd', land: true },
    'x-1_y14': { lods: 'cd', land: false, ring: true },
    x18_y13: { lods: 'cd', land: false, ring: true },
    x05_y19: { lods: 'd', land: false, ring: true },
  },
}

describe('띠 타일 추리기', () => {
  it('가장 높은 단계는 그대로 쓴다', () => {
    expect(pickRing(index, 2).tiles).toEqual(index.tiles)
  })

  it('노트북은 먼 단계만 쓰고 도시 타일은 건드리지 않는다', () => {
    const t = pickRing(index, 1).tiles
    expect(t['x-1_y14'].lods).toBe('d')
    expect(t.x05_y06.lods).toBe('acd')
    expect(Object.keys(t)).toHaveLength(4)
  })

  it('끄면 도시 타일만 남고 낮추지 않은 산줄기를 받는다', () => {
    const none = pickRing(index, 0)
    expect(Object.keys(none.tiles)).toEqual(['x05_y06'])
    expect(outerFile(none)).toBe('global/outer.bin')
    expect(outerFile(pickRing(index, 1))).toBe('global/outer_ring.bin')
  })

  it('주소가 선택지보다, 선택지가 단계보다 먼저다', () => {
    expect(ringLevel(0, undefined, null)).toBe(2)
    expect(ringLevel(3, undefined, null)).toBe(1)
    expect(ringLevel(3, 0, null)).toBe(0)
    expect(ringLevel(0, 1, '0')).toBe(0)
  })
})
