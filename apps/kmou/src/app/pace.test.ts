import { expect, test } from 'vitest'
import { Pace, below, lighter } from './pace'

/** ms마다 한 프레임씩 seconds초. 돌아온 말들을 모은다 */
const run = (p: Pace, ms: number | ((scale: number) => number), seconds: number) => {
  const said: string[] = []
  for (let t = 0; t < seconds * 1000;) {
    const e = typeof ms === 'number' ? ms : ms(p.scale)
    t += e
    const r = p.frame(e, false)
    if (r) said.push(r)
  }
  return said
}

test('빠른 기기에서는 해상도를 건드리지 않는다', () => {
  const p = new Pace()
  expect(run(p, 16.7, 60)).toEqual([])
  expect(p.scale).toBe(1)
})

test('느리면 30프레임이 될 때까지 낮추고, 거기서 오르내리지 않는다', () => {
  const p = new Pace()
  // 온 해상도에서 50ms, 화소 수에 비례
  const cost = (s: number) => 6 + 44 * s * s
  run(p, cost, 20)
  expect(cost(p.scale)).toBeLessThan(36)
  const settled = p.scale
  expect(run(p, cost, 60)).toEqual([])
  expect(p.scale).toBe(settled)
})

test('무거운 곳을 벗어나면 천천히 되돌린다', () => {
  const p = new Pace()
  run(p, 50, 5)
  expect(p.scale).toBeLessThan(0.7)
  run(p, 12, 60)
  expect(p.scale).toBe(1)
})

test('가장 낮은 해상도로도 느리면 단계를 낮추라고 한다', () => {
  expect(run(new Pace(), 70, 30)).toContain('preset')
})

test('자료를 받는 동안과 탭을 떠난 틈은 세지 않는다', () => {
  const p = new Pace()
  for (let i = 0; i < 200; i++) expect(p.frame(90, true)).toBeNull()
  for (let i = 0; i < 20; i++) {
    expect(p.frame(1500, false)).toBeNull()
    expect(p.frame(16, false)).toBeNull()
  }
  expect(p.scale).toBe(1)
})

test('단계의 차례', () => {
  expect(below('high')).toBe('medium')
  expect(below('low')).toBeNull()
  expect(lighter('high', 'medium')).toBe('medium')
})

test('아주 느린 기기(프레임마다 0.4초 넘게)도 느리다고 안다', () => {
  expect(run(new Pace(), 900, 40)).toContain('preset')
})

test('화면이 30Hz로 묶인 기기에서는 한 번만 올려 보고, 못 버티면 그 아래에 머문다', () => {
  const p = new Pace()
  run(p, 50, 3)
  const low = p.scale
  // 낮은 해상도에서는 33.3ms에 묶이고, 한 단계만 올려도 버거운 기기
  const said = run(p, (s) => (s > low + 0.01 ? 50 : 33.3), 120)
  expect(said.filter((v) => v === 'scale')).toHaveLength(2)
  expect(p.scale).toBeCloseTo(low, 1)
})

test('가벼운 곳과 무거운 곳을 오가도 해상도를 끝없이 올렸다 내렸다 하지 않는다', () => {
  const p = new Pace()
  const said: string[] = []
  // 10초마다 무거운 곳(온 해상도에서 50ms)과 가벼운 곳(16ms)을 오간다
  for (let k = 0; k < 40; k++) said.push(...run(p, (s) => (k % 2 ? 16 : 6 + 44 * s * s), 10))
  expect(said.filter((v) => v === 'scale').length).toBeLessThan(12)
})
