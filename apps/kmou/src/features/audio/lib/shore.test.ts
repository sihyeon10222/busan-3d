import { expect, test } from 'vitest'
import { nearestShore } from './shore'

/** 바라보는 방위(도)의 차이 */
const off = (s: { x: number; z: number }, deg: number) => {
  const d = (Math.atan2(s.z, s.x) * 180) / Math.PI - deg
  return Math.abs(((d + 540) % 360) - 180)
}
const ray = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]

test('곧은 물가는 어느 쪽에 있든 그 방향과 거리를 찾는다', () => {
  for (const far of [3, 18, 70, 400])
    for (let deg = 0; deg < 360; deg += 11) {
      const [ux, uz] = ray(deg)
      const s = nearestShore((x, z) => x * ux + z * uz > far, 0, 0)
      expect(off(s, deg)).toBeLessThan(8)
      expect(Math.abs(s.far / far - 1)).toBeLessThan(0.08)
      expect(s.open).toBeLessThan(0.2)
    }
})

test('양쪽에 물이 있으면 가까운 쪽을 고른다', () => {
  const s = nearestShore((x) => x > 45 || x < -18, 0, 0)
  expect(off(s, 180)).toBeLessThan(5)
  expect(s.far).toBeCloseTo(18, 0)
})

test('사방이 물이면 둘러싸였다고 하고, 앞의 방향을 지킨다', () => {
  const s = nearestShore(() => true, 5, 5, { x: 5, z: 25 })
  expect(s.far).toBe(0)
  expect(s.open).toBeGreaterThan(0.95)
  expect(off({ x: s.x - 5, z: s.z - 5 }, 90)).toBeLessThan(1)
})

test('같은 거리로 양쪽이 물인 방파제도 둘러싸인 것이다', () => {
  expect(nearestShore((x) => Math.abs(x) > 6, 0, 0).open).toBeGreaterThan(0.9)
})

test('물이 없으면 아주 멀다고 한다', () => {
  expect(nearestShore(() => false, 3, 4).far).toBe(1e3)
})
