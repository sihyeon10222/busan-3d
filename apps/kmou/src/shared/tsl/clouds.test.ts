import { expect, test } from 'vitest'
import { upperTail } from './clouds'

test('덮는 비율에서 정규분포의 문턱을 구한다', () => {
  expect(upperTail(0.5)).toBeCloseTo(0, 2)
  expect(upperTail(0.1587)).toBeCloseTo(1, 2)
  expect(upperTail(0.8413)).toBeCloseTo(-1, 2)
  expect(upperTail(0.0228)).toBeCloseTo(2, 2)
})
