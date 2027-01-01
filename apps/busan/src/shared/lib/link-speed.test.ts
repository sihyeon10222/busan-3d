import { expect, it } from 'vitest'
import { LinkSpeed } from './link-speed'

it('받는 동안의 시간으로만 빠르기를 잰다', () => {
  const s = new LinkSpeed()
  expect(s.rate).toBe(Infinity)
  s.begin(0)
  for (let i = 1; i <= 8; i++) s.end(1e6, i * 500, i < 8)
  expect(s.rate).toBeCloseTo(2, 1)
  // 1분을 논 뒤에도 그대로다
  s.begin(64000)
  s.end(1e6, 64500, false)
  expect(s.rate).toBeCloseTo(2, 1)
})

it('통신이 느려지면 몇 초 안에 따라간다', () => {
  const s = new LinkSpeed()
  s.begin(0)
  for (let i = 1; i <= 10; i++) s.end(1e7, i * 500, true)
  expect(s.rate).toBeGreaterThan(15)
  for (let i = 1; i <= 10; i++) s.end(1e6, 5000 + i * 2000, true)
  expect(s.rate).toBeLessThan(2)
})

it('크기를 모르는 파일은 셈에 넣지 않는다', () => {
  const s = new LinkSpeed()
  s.begin(0)
  for (let i = 1; i <= 4; i++) s.end(1e7, i * 500, true)
  const before = s.rate
  s.end(0, 9000, false)
  s.begin(20000)
  s.end(0, 29000, false)
  expect(s.rate).toBe(before)
})
