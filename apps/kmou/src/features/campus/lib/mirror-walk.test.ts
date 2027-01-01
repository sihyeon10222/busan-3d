import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { MIRROR, reachOf } from './mirror-walk'

test('비추는 그림의 범위와 눈금이 굽는 쪽과 같다', () => {
  const py = readFileSync(new URL('../../../../scripts/bake_mirror.py', import.meta.url), 'utf8')
  const [, side, x, z, step] = py.match(/SIDE, CX, CZ, STEP = (\d+), (-?\d+), (-?\d+), ([\d.]+)/)!
  expect([+side, +x, +z, +step]).toEqual([MIRROR.side, MIRROR.x, MIRROR.z, MIRROR.step])
})

test('걸음 수가 다른 단계도 비슷한 거리까지 본다', () => {
  for (const steps of [8, 18, 24, 32]) {
    expect(reachOf(steps)).toBeGreaterThan(45)
    expect(reachOf(steps)).toBeLessThan(700)
  }
})
