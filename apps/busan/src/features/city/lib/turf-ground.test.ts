import { describe, expect, it } from 'vitest'
import { packClass } from './surface-codes'
import { WHOLE, grows, leanOf, pathCuts, soilHeight, toRoad } from './turf-ground'

describe('soilHeight', () => {
  // x < 0 은 14cm 높은 길, 그 밖은 동쪽으로 10% 오르는 풀밭
  const probe = { height: (x: number) => (x <= 0 ? 0.14 : x * 0.1), road: (x: number) => x }
  it('길에서 먼 점은 그대로 읽는다', () => expect(soilHeight(probe, 4, 0)).toBeCloseTo(0.4))
  it('길에 걸친 점은 풀밭의 기울기를 이어 어림한다', () => expect(soilHeight(probe, 0, 0)).toBeCloseTo(0))
  it('둘레가 모두 길이면 길의 높이를 쓴다', () => expect(soilHeight({ height: () => 0.14, road: () => -1 }, 0, 0)).toBe(0.14))
  it('모르는 높이는 모른다고 한다', () => expect(soilHeight({ height: () => null, road: () => 3 }, 0, 0)).toBeNull())
})

describe('풀이 나는 자리', () => {
  it('잔디는 어디서나, 부지는 비탈에서만', () => {
    expect(grows(packClass(7, 0), 0)).toBe(true)
    expect(grows(packClass(14, 2), 0.1)).toBe(false)
    expect(grows(packClass(14, 2), 0.5)).toBe(true)
    // 가게 앞의 좁은 턱
    expect(grows(packClass(14, 2), 0.5, 0.6, 3)).toBe(false)
  })
  it('축대가 걸친 칸에는 나지 않는다', () => expect(grows(packClass(7, 0), 1.6)).toBe(false))
  it('산책로에 걸친 칸은 길 밖의 쪽만 남긴다', () => {
    const cut = pathCuts([
      [1, 1, 0, 2.5],
      [6, 1, 0, 2.5],
    ])
    expect(cut(1, -1)).toBeNull()
    expect(cut(1, 6)).toBe(WHOLE)
    // 길의 남쪽(z = 1.5) 가장자리가 지나는 칸: 남쪽 끝은 남고 북쪽 끝은 잘린다
    const [x, z, d] = cut(1, 0)!
    expect(x * 1 + z * 1.9 + d).toBeGreaterThan(0)
    expect(x * 1 + z * 0.5 + d).toBeLessThan(0)
  })
  it('기울기는 네 모서리에서 잰다', () => expect(leanOf([0, 1, 0, 1])).toBeCloseTo(0.5))
  it('거리 채널의 가운데가 0이다', () => expect(toRoad(128)).toBe(0))
})
