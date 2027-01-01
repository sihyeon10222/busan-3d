import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { LAMP_POINTS, LAMP_REACH, pickLamps } from './lamps'
import { LAMP_FULL, LAMP_GAIN } from './world'

const row = (n: number, step: number) => Array.from({ length: n }, (_, i) => [i * step, 4, 0, 1]).flat()
const eye = { x: 0, y: 4, z: 0 }

test('가까운 차례로 열두 개까지만 고른다', () => {
  const { picked, reach } = pickLamps(row(30, 5), eye)
  expect(picked).toHaveLength(LAMP_POINTS)
  expect(picked.map((p) => p.at[0])).toEqual(Array.from({ length: LAMP_POINTS }, (_, i) => i * 5))
  // 열셋째 등까지의 거리에서 끝난다
  expect(reach).toBe(LAMP_POINTS * 5)
})

test('세는 등이 바뀌는 자리에서 세기가 0에 가까워 빛이 튀지 않는다', () => {
  const lamps = row(13, 5)
  // 열둘째와 열셋째의 차례가 막 바뀌는 자리
  const at = (x: number) => pickLamps([...lamps.slice(0, 44), 55, 4, 0, 1, -55.01, 4, 0, 1], { x, y: 4, z: 0 }).picked[LAMP_POINTS - 1].power
  expect(at(0)).toBeLessThan(0.001)
  expect(at(0.01)).toBeLessThan(0.002)
})

test('등이 적으면 95m까지 세고 그 끝에서 꺼진다', () => {
  const { picked, reach } = pickLamps([10, 4, 0, 1, LAMP_REACH - 0.01, 4, 0, 1, LAMP_REACH + 1, 4, 0, 1], eye)
  expect(reach).toBe(LAMP_REACH)
  expect(picked).toHaveLength(2)
  expect(picked[1].power).toBeLessThan(0.001)
})

test('가로등 그림의 눈금이 굽는 쪽과 같다', () => {
  const py = readFileSync(new URL('../../../scripts/bake_lamps.py', import.meta.url), 'utf8')
  expect(Number(/^FULL = ([\d.]+)/m.exec(py)?.[1])).toBe(LAMP_FULL)
})

/** 부두: 가로등 스물(20m마다)과 갑판등 열넷(9m마다) */
const street = Array.from({ length: 20 }, (_, i) => [i * 20, 6, 0, 0.3]).flat()
const deckRow = Array.from({ length: 14 }, (_, i) => [120 + i * 9, 8, 14, 0.5]).flat()
const quay = [...street, ...deckRow]
const walk = (visit: (powers: Map<number, number>) => void) => {
  for (let x = 0; x < 380; x++) {
    const m = new Map<number, number>()
    for (const p of pickLamps(quay, { x, y: 2, z: 4 }, street.length).picked) m.set(p.at[0] * 100 + p.at[2], p.power / LAMP_GAIN)
    visit(m)
  }
}

test('부두를 1m씩 걸어도 등의 빛이 한 번에 꺼지거나 켜지지 않는다', () => {
  let last: Map<number, number> | null = null
  let most = 0
  walk((now) => {
    if (last) for (const k of new Set([...now.keys(), ...last.keys()])) most = Math.max(most, Math.abs((now.get(k) ?? 0) - (last.get(k) ?? 0)))
    last = now
  })
  // 가장 센 등(0.5)의 4분의 1 아래
  expect(most).toBeLessThan(0.125)
})

test('갑판등 곁에서도 발밑의 가로등은 다 켜져 있다', () => {
  walk((now) => expect(Math.max(...[...now].filter(([k]) => k % 100 === 0).map(([, p]) => p))).toBeGreaterThan(0.29))
})
