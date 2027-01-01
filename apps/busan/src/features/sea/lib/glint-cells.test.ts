import { describe, expect, it } from 'vitest'
import { CELL_PIXELS, LOWEST_VIEW, glintGrain, glintLevel, glintSplit, glintStrip, glintUnit, glintWidth } from './glint-cells'

describe('glintSplit', () => {
  it('점으로 나눠도 평균 밝기는 그대로다', () => {
    for (const mean of [0.0004, 0.02, 0.3, 4]) {
      for (const down of [0.02, 0.2, 0.9]) {
        const { cover } = glintStrip(down)
        const { chance, value } = glintSplit(mean, cover, 1.1)
        expect(chance * cover * value).toBeCloseTo(mean, 9)
      }
    }
  })

  it('평균이 낮으면 드물게 켜지고, 켜진 점은 봉우리 밝기를 지킨다', () => {
    const { cover } = glintStrip(0.3)
    const dim = glintSplit(0.001, cover, 1.1)
    const bright = glintSplit(0.2, cover, 1.1)
    expect(dim.chance).toBeLessThan(bright.chance)
    expect(dim.value).toBeCloseTo(1.1, 9)
    expect(bright.value).toBeCloseTo(1.1, 9)
  })

  it('평균이 봉우리를 넘으면 모든 칸이 켜지고 밝기가 평균을 따라 오른다', () => {
    const { cover } = glintStrip(0.5)
    const { chance, value } = glintSplit(3, cover, 1.1)
    expect(chance).toBe(1)
    expect(value).toBeCloseTo(3 / cover, 9)
  })

  it('반짝임이 없으면 켜지지 않는다', () => {
    expect(glintSplit(0, 0.5, 1.1)).toEqual({ chance: 0, value: 0 })
  })
})

describe('glintStrip', () => {
  it('스치는 시선일수록 선이 가늘고, 아주 낮은 시선에서는 더 가늘어지지 않는다', () => {
    expect(glintStrip(0.3).half).toBeLessThan(glintStrip(0.5).half)
    expect(glintStrip(0.01).half).toBe(LOWEST_VIEW)
    expect(glintStrip(1).cover).toBeLessThanOrEqual(1)
  })
})

describe('거리와 점의 진하기', () => {
  /** 해의 길 한가운데에서 화소 하나에 드는 반짝임의 수(내려다보는 정도 0.42) */
  const count = (height: number) => {
    const footprint = (height / 0.42) * 0.00085
    const mean = 0.5
    return mean / glintUnit(mean / 11 / 0.5, footprint ** 2 / 0.42, 2.2)
  }

  it('높이 오를수록 점이 옅어져 고른 광택으로 넘어간다', () => {
    const grain = [60, 300, 1200, 3000].map((h) => glintGrain(count(h)))
    expect(grain[0]).toBe(1)
    for (let i = 1; i < grain.length; i++) expect(grain[i]).toBeLessThanOrEqual(grain[i - 1])
    expect(grain[3]).toBeLessThan(0.15)
  })

  it('가까이서는 점 하나의 밝기가 상한에 멈추고 드물게 켜진다', () => {
    expect(glintUnit(1, 1e-9, 2.2)).toBe(2.2)
    expect(count(60)).toBeLessThan(1)
  })

  it('가까운 점은 옆으로 길고 먼 점은 화소만 하다', () => {
    expect(glintWidth(0.02)).toBeCloseTo(2, 9)
    expect(glintWidth(1)).toBeCloseTo(1, 9)
  })
})

describe('glintLevel', () => {
  it('화면에서 칸의 세로 크기가 거리와 상관없이 같다', () => {
    // 칸의 한 변 x 내려다보는 정도 / 화소가 덮는 길이 = 화면에서의 세로 화소 수
    for (const [footprint, down] of [
      [0.05, 0.3],
      [0.8, 0.3],
      [6, 0.6],
    ]) {
      expect((2 ** glintLevel(footprint, down) * down) / footprint).toBeCloseTo(CELL_PIXELS, 6)
    }
  })

  it('두 배 멀어지면 칸이 한 단계 커진다', () => {
    expect(glintLevel(2, 0.4) - glintLevel(1, 0.4)).toBeCloseTo(1, 9)
  })

  it('아주 가까운 물에서는 칸이 6cm보다 작아지지 않는다', () => {
    expect(glintLevel(0.0001, 0.5)).toBe(-4)
  })
})
