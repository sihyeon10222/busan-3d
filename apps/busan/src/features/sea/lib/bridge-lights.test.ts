import { describe, expect, it } from 'vitest'
import { FLOW } from '../../../shared/tsl/bridge-show'
import { packLine } from './bridge-lights'

describe('다리의 불빛 줄', () => {
  it('광안대교의 색은 축을 따라 흐른다: 중앙의 자리가 0이고 1km에 한 바퀴쯤 돈다', () => {
    const s = 500
    const end = [4815.07 + 0.618733 * s, -(3297.16 + 0.785602 * s)]
    const [, , c] = packLine([4815.07, -3297.16, end[0], end[1], 20, 50, 1, 1])
    expect(c.x).toBeCloseTo(0, 6)
    expect(c.y).toBeCloseTo(s * FLOW.gwangan.along, 4)
    expect(c.w).toBeCloseTo(s, 2)
  })

  it('부산항대교의 색은 높이가 정해 두 끝이 같다', () => {
    const [, , c] = packLine([-1300, 1500, -600, 750, 60, 150, 1, 1])
    expect(c.x).toBe(c.y)
    expect(c.z).toBe(FLOW.harbor.rate)
  })
})
