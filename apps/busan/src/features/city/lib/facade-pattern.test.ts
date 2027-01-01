import { describe, expect, it } from 'vitest'
import { stripesNumber } from './facade-pattern'

describe('줄무늬가 화소를 덮는 몫', () => {
  it('화소가 줄보다 훨씬 작으면 줄 위는 1, 줄 밖은 0이다', () => {
    expect(stripesNumber(0.002, 0.1, 0.004, 0.0005)).toBeCloseTo(1, 5)
    expect(stripesNumber(0.05, 0.1, 0.004, 0.0005)).toBeCloseTo(0, 5)
  })

  it('화소가 주기보다 훨씬 크면 어디서나 평균(폭 / 주기)이다', () => {
    for (const x of [0.01, 0.37, 2.2]) expect(stripesNumber(x, 0.1, 0.004, 7)).toBeCloseTo(0.04, 2)
  })

  it('음수 자리에서도 같은 주기로 이어진다', () => {
    expect(stripesNumber(-0.098, 0.1, 0.004, 0.0005)).toBeCloseTo(1, 5)
  })
})
