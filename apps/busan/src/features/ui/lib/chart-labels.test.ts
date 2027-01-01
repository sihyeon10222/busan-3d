import { describe, expect, it } from 'vitest'
import { fitLabel, nearestSpot, pickLabels } from './chart-labels'

const label = (item: string, x: number, y: number) => ({ item, x, y, length: item.length })

describe('pickLabels', () => {
  it('겹치는 이름은 앞의 것만 남긴다', () => {
    expect(pickLabels([label('광안리', 0.7, 0.3), label('남천동', 0.72, 0.31), label('서면', 0.4, 0.3)])).toEqual(['광안리', '서면'])
  })

  it('줄이 다르면 가로로 가까워도 둘 다 남는다', () => {
    expect(pickLabels([label('광안리', 0.7, 0.3), label('수영', 0.7, 0.2)])).toEqual(['광안리', '수영'])
  })

  it('긴 이름일수록 넓게 비켜야 한다', () => {
    expect(pickLabels([label('감만·신선대 부두', 0.5, 0.5), label('북항', 0.66, 0.5)])).toEqual(['감만·신선대 부두'])
    expect(pickLabels([label('영도', 0.5, 0.5), label('북항', 0.66, 0.5)])).toEqual(['영도', '북항'])
  })

  it('가장자리의 이름은 안으로 밀고, 맨 위의 이름은 점 아래에 둔다', () => {
    const left = fitLabel(0.02, 0.3, 2)
    expect(left.x).toBeCloseTo(0.06)
    expect(left.below).toBe(false)
    expect(fitLabel(0.99, 0.02, 5)).toEqual({ x: expect.closeTo(0.85), below: true })
    expect(fitLabel(0.5, 0.5, 5)).toEqual({ x: 0.5, below: false })
  })
})

it('포개진 점에서는 누른 자리에 가장 가까운 것을 고른다', () => {
  const seomyeon = { x: 79, y: 45 }
  const jeonpo = { x: 84, y: 47 }
  // 뒤에 온 점이 위에 그려져도 한가운데를 누르면 그 점이다
  expect(nearestSpot([seomyeon, jeonpo], 79, 45, 10)).toBe(seomyeon)
  expect(nearestSpot([seomyeon, jeonpo], 85, 47, 10)).toBe(jeonpo)
  expect(nearestSpot([seomyeon, jeonpo], 120, 47, 10)).toBeNull()
})
