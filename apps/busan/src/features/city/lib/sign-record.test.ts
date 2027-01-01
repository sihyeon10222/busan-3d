import { describe, expect, it } from 'vitest'
import { LAYER, LayerPool, YIELD, givers } from './sign-record'

describe('LayerPool', () => {
  it('이어진 층을 빌려주고, 돌려받은 자리를 다시 쓴다', () => {
    const p = new LayerPool(6)
    expect(p.take(2)).toBe(0)
    expect(p.take(3)).toBe(2)
    expect(p.take(2)).toBe(-1)
    p.give(0, 2)
    expect(p.free).toBe(3)
    // 빈 층은 셋이지만 이어진 것은 둘뿐이다
    expect(p.take(3)).toBe(-1)
    expect(p.take(2)).toBe(0)
  })

  it('기록의 칸 수를 층 수로 올림한다', () => {
    const one = LAYER.width * LAYER.height
    expect(LayerPool.needed(one)).toBe(1)
    expect(LayerPool.needed(one + 1)).toBe(2)
  })
})

describe('givers', () => {
  const held = [
    { away: 300, of: '옆' },
    { away: 14000, of: '떠나온 곳' },
    { away: 900, of: '건너편' },
  ]

  it('가장 먼 타일부터 내놓는다', () => {
    expect(givers(held, 200)).toEqual(['떠나온 곳', '건너편'])
  })

  it('비슷하게 먼 타일의 층은 빼앗지 않는다', () => {
    expect(givers(held, 900 - YIELD)).toEqual(['떠나온 곳'])
    expect(givers(held, 14000)).toEqual([])
  })
})
