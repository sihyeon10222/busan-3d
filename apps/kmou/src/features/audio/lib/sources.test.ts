import { expect, test } from 'vitest'
import { createEngine, firingAt, rpmAt } from './engine'
import { brownLoop, flagLoop, insectLoop, leafLoop, seeded, whiteLoop } from './noise'

const RATE = 48000
const loops: [string, Float32Array][] = [
  ['흰 잡음', whiteLoop(RATE * 2, seeded(1))],
  ['낮은 잡음', brownLoop(RATE * 4, seeded(2))],
  ['잎', leafLoop(RATE, 3, seeded(3))],
  ['깃발', flagLoop(RATE, 3, seeded(4))],
  ['귀뚜라미', insectLoop(RATE, 4, seeded(5), true)],
  ['긴 울음', insectLoop(RATE, 4, seeded(6), false)],
]

test.each(loops)('%s: 고리의 끝과 처음이 이어진다', (_, d) => {
  let most = 0
  for (let i = 1; i < d.length; i++) most = Math.max(most, Math.abs(d[i] - d[i - 1]))
  expect(Math.abs(d[0] - d[d.length - 1])).toBeLessThanOrEqual(most)
  expect(most).toBeGreaterThan(0)
})

test('낮은 잡음의 이음매는 다른 자리의 걸음보다 크지 않다', () => {
  const d = loops[1][1]
  let sum = 0
  for (let i = 1; i < d.length; i++) sum += (d[i] - d[i - 1]) ** 2
  expect(Math.abs(d[0] - d[d.length - 1])).toBeLessThan(4 * Math.sqrt(sum / d.length))
})

test.each(loops)('%s: 평균이 0이고 1을 넘지 않는다', (_, d) => {
  let sum = 0
  let top = 0
  for (const v of d) {
    expect(Number.isFinite(v)).toBe(true)
    sum += v
    top = Math.max(top, Math.abs(v))
  }
  expect(Math.abs(sum / d.length)).toBeLessThan(1e-5)
  expect(top).toBeLessThanOrEqual(1.00001)
})

test('같은 씨앗은 같은 잡음을 낸다', () => {
  expect(whiteLoop(64, seeded(9))).toEqual(whiteLoop(64, seeded(9)))
  expect(whiteLoop(64, seeded(9))).not.toEqual(whiteLoop(64, seeded(10)))
})

test('엔진은 단마다 회전이 오르고 변속하면 떨어진다', () => {
  expect(rpmAt(0)).toBe(700)
  expect(rpmAt(2.5)).toBeGreaterThan(rpmAt(1))
  expect(rpmAt(2.9)).toBeLessThan(rpmAt(2.7))
  expect(rpmAt(9)).toBeGreaterThan(rpmAt(6))
  expect(firingAt(0)).toBeCloseTo(35)
  for (let v = 0; v < 20; v += 0.1) expect(rpmAt(v)).toBeLessThanOrEqual(1850)
})

test('버스가 단번에 서도 엔진은 되살아나지 않고 2초 안에 공회전으로 가라앉는다', () => {
  const engine = createEngine()
  engine(9, 0)
  let last = engine(9, 1 / 60).rpm
  for (let t = 0; t < 2; t += 1 / 60) {
    const { rpm } = engine(0, 1 / 60)
    expect(rpm).toBeLessThanOrEqual(last)
    last = rpm
  }
  expect(last).toBeLessThan(730)
})

test('서서히 늦추는 버스도 회전이 되살아나지 않는다', () => {
  const engine = createEngine()
  let last = engine(9, 0).rpm
  for (let v = 9; v > 0; v -= 5 / 60) {
    const { rpm } = engine(v, 1 / 60)
    expect(rpm).toBeLessThanOrEqual(last)
    last = rpm
  }
})

test('섰다가 다시 떠나면 변속하며 오른다', () => {
  const engine = createEngine()
  engine(9, 0)
  for (let i = 0; i < 300; i++) engine(0, 1 / 60)
  const all = Array.from({ length: 600 }, () => engine(9, 1 / 60).rpm)
  let drops = 0
  for (let i = 1; i < all.length; i++) if (all[i] < all[i - 1] - 300) drops++
  expect(drops).toBe(2)
  expect(all.at(-1)).toBeCloseTo(rpmAt(9), -1)
})
