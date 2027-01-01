import { describe, expect, it } from 'vitest'
import { FLASH, flashChance, sparkShare } from './town-panes'

describe('칸 하나가 내는 빛', () => {
  it('화소보다 작은 칸은 그대로 켜고, 여러 화소를 덮는 칸은 넓이만큼 어둡다', () => {
    expect(sparkShare(1)).toBe(1)
    expect(sparkShare(2)).toBe(1)
    // 한 변이 화소 5개인 칸: 덮는 화소 25개에 나눠도 한 화소 칸의 두 배쯤이다
    expect(sparkShare(0.2) * 25).toBeCloseTo(1.96, 1)
  })
})

describe('먼 번쩍임의 확률', () => {
  it('해를 되비추는 방향에서 가장 크고 벗어날수록 준다', () => {
    expect(flashChance(0, 'tank')).toBe(FLASH.tank.most)
    expect(flashChance(0.2, 'sash')).toBeLessThan(flashChance(0.1, 'sash'))
  })

  it('비껴 선 면은 거의 켜지지 않는다', () => {
    expect(flashChance(1.4, 'sash')).toBeLessThan(1e-4)
    expect(flashChance(Math.PI / 2, 'tank')).toBeLessThan(2e-3)
  })
})
