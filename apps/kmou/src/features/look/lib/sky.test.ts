import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { CLOUDS } from './cloud-looks'
import { GOLDEN_ALT, TIMES } from './sky'

test('늦은 오후의 해 고도는 그늘을 굽는 도구와 같다', () => {
  // 다르면 700m 밖의 구운 그늘이 가까운 실시간 그림자와 이어지지 않는다
  const bake = readFileSync('scripts/bake_shade.py', 'utf8')
  expect(Number(/^GOLDEN_ALT = ([\d.]+)/m.exec(bake)?.[1])).toBe(GOLDEN_ALT)
})

test('모든 시간대에 구름이 있고 하늘을 다 덮지는 않는다', () => {
  for (const t of TIMES) {
    expect(CLOUDS[t].cover).toBeGreaterThan(0)
    expect(CLOUDS[t].cover).toBeLessThan(0.5)
    expect(CLOUDS[t].shade).toBeLessThanOrEqual(1)
  }
})
