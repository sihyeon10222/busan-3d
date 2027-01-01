import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { SHORE, shoreMeters } from './shore-distance'

test('물가 그림의 눈금이 굽는 쪽과 같다', () => {
  const py = readFileSync(new URL('../../../../scripts/bake_shore.py', import.meta.url), 'utf8')
  const line = /^LO, HI, BEND = ([-\d.]+), ([-\d.]+), ([-\d.]+)/m.exec(py)
  expect(line?.slice(1).map(Number)).toEqual([SHORE.lo, SHORE.hi, SHORE.bend])
})

test('양 끝이 맞고 물가에서는 10cm보다 촘촘하다', () => {
  expect(shoreMeters(0)).toBeCloseTo(SHORE.lo)
  expect(shoreMeters(1)).toBeCloseTo(SHORE.hi)
  const step = (v: number) => shoreMeters(v + 1 / 255) - shoreMeters(v)
  const zero = Array.from({ length: 256 }, (_, i) => i / 255).find((v) => shoreMeters(v) >= 0)!
  expect(step(zero)).toBeLessThan(0.1)
})
