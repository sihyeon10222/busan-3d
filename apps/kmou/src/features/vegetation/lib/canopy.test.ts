import { expect, test } from 'vitest'
import { createCanopy } from './canopy'

const grove = (cx: number, cz: number, n = 30) =>
  new Float32Array(Array.from({ length: n }, (_, i) => [cx + (i % 6) * 4 - 10, 0, cz + Math.floor(i / 6) * 4 - 8, 0]).flat())
const eye = (x: number, z: number, y = 1.7) => ({ x, y, z })

test('나무가 있는 쪽에서만 잎 소리가 난다', () => {
  const c = createCanopy(() => 0)
  c.add(grove(25, 25))
  const [ne, se] = [c.around(eye(0, 0))[0], c.around(eye(0, 0))[1]]
  expect(se.amount).toBeGreaterThan(0.2)
  expect(se.x).toBeGreaterThan(5)
  expect(se.z).toBeGreaterThan(5)
  expect(ne.amount).toBeLessThan(se.amount * 0.3)
})

test('다가가면 커지고, 멀거나 높이 날면 사라진다', () => {
  const c = createCanopy(() => 0)
  c.add(grove(0, 0))
  const total = (e: ReturnType<typeof eye>) => c.around(e).reduce((s, t) => s + t.amount, 0)
  expect(total(eye(0, 0))).toBeGreaterThan(total(eye(35, 0)))
  expect(total(eye(200, 0))).toBe(0)
  expect(total(eye(0, 0, 120))).toBe(0)
})

test('한 걸음에 크기가 튀지 않는다', () => {
  const c = createCanopy(() => 0)
  c.add(grove(0, 0))
  let last = c.around(eye(-90, 3)).reduce((s, t) => s + t.amount, 0)
  for (let x = -89; x < 90; x++) {
    const now = c.around(eye(x, 3)).reduce((s, t) => s + t.amount, 0)
    expect(Math.abs(now - last)).toBeLessThan(0.45)
    last = now
  }
})
