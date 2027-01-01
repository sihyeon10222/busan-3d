import { describe, expect, it } from 'vitest'
import { boardReach, streetScale } from './board-reach'

describe('입간판의 판', () => {
  it('거리의 물건을 끈 단계에서도 그린다', () => {
    expect(streetScale('pot_a', 0)).toBe(0)
    expect(streetScale('sign_a', 0)).toBeGreaterThan(0)
    expect(streetScale('sign_x', 0)).toBe(streetScale('sign_a', 0))
  })

  it('가장 낮은 단계의 처음 화질에서 20m 넘게 보인다', () => {
    // app/device-tier.ts의 3단계: street.props 0, 처음 칸의 거리 배율 0.38
    expect(boardReach(0) * 0.38).toBeGreaterThan(20)
  })

  it('물건을 더 멀리 그리는 단계에서는 판도 그만큼 멀리 간다', () => expect(boardReach(1)).toBeGreaterThan(boardReach(0.6)))
})
