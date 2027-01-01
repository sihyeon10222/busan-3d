import { describe, expect, it } from 'vitest'
import { HORIZON, REACH, mirrorShareNumber, reachAt, strideFor, streetRise, streetShare } from './town-reach'

describe('도시 전체 높이 지도를 걷는 걸음', () => {
  it('제 건물의 몫이 지도에서 사라지는 32m 밖에서 걷기 시작한다', () => {
    // 지붕 높이 지도는 28m 창의 최고값을 36m로 편 것이다(scripts/web/bake_global.py shade()의 maximum_filter 7, uniform_filter 9, 4m 칸)
    expect(reachAt(0)).toBeGreaterThanOrEqual((7 * 4) / 2 + (9 * 4) / 2)
  })

  it('마지막 걸음이 10km를 넘어 도시를 둘러싼 산줄기까지 닿는다', () => {
    expect(reachAt(REACH.steps - 1)).toBeGreaterThan(10000)
    // 지도는 한 변 18km다. 그보다 멀리 걸으면 읽을 것이 없다
    expect(reachAt(REACH.steps - 1)).toBeLessThan(18000)
  })

  it('걸음 수를 줄인 단계도 같은 자리에서 떠나 같은 거리까지 닿는다', () => {
    expect(strideFor(REACH.steps).grow).toBeCloseTo(REACH.grow, 6)
    const few = strideFor(9)
    expect(few.first).toBe(REACH.first)
    expect(few.first * few.grow ** (few.steps - 1)).toBeCloseTo(reachAt(REACH.steps - 1), 3)
    expect(few.grow).toBeGreaterThan(REACH.grow)
  })

  it('지평선의 어두움은 하늘을 더 밝게 하지 않는다', () => {
    expect(HORIZON.dim).toBeGreaterThan(0)
    expect(HORIZON.dim).toBeLessThanOrEqual(1)
    expect(HORIZON.top).toBeGreaterThan(0)
  })
})

describe('거울 반사의 몫', () => {
  it('유리만 있으면 1, 벽만 있으면 0', () => {
    expect(mirrorShareNumber(1, 0.2, 0.034, 0.7)).toBeCloseTo(1, 5)
    expect(mirrorShareNumber(0, 0.2, 0.034, 0.7)).toBe(0)
  })

  it('정면에서는 반사율의 비대로, 비스듬할수록 넓이의 비에 가까워진다', () => {
    const front = mirrorShareNumber(0.35, 0.12, 0.034, 1)
    expect(front).toBeCloseTo((0.35 * 0.12) / (0.35 * 0.12 + 0.65 * 0.034), 5)
    expect(mirrorShareNumber(0.35, 0.12, 0.034, 0.02)).toBeCloseTo(0.35, 1)
  })
})

describe('길 건너의 벽', () => {
  it('하늘이 좁을수록 맞은편의 지붕 선이 높다', () => {
    expect(streetRise(0.1, 0.35)).toBeGreaterThan(1)
    expect(streetRise(0.6, 0.95)).toBeLessThan(0.3)
    expect(streetRise(1, 1)).toBe(0)
  })

  it('둘레 지붕보다 높은 창에는 걸리지 않는다', () => {
    expect(streetShare(3, 12)).toBe(1)
    expect(streetShare(12, 12)).toBe(0)
    expect(streetShare(120, 40)).toBe(0)
  })
})
