import { describe, expect, it } from 'vitest'
import type { Container } from '../shared/lib/container'
import { createShore } from './shoreline'

/** 북서쪽 모서리의 100m 블록 하나에만 물가가 있다. 동 -8950에서 끊기는 높이 2.5m 안벽이고 그 동쪽은 물 */
const quay = (): Container => {
  const index = new Uint16Array(180 * 180)
  index[0] = 2
  index[1] = 1
  const d = new Uint8Array(625)
  for (let r = 0; r < 25; r++) for (let c = 0; c < 25; c++) d[r * 25 + c] = Math.min(255, Math.max(0, ((c + 0.5) * 4 - 50 + 32) * 4))
  return { head: { sections: [], blocks: 180, side: 25, cell: 4 }, data: { index, d, h: new Uint16Array(625).fill(2250) } } as unknown as Container
}

describe('createShore', () => {
  const shore = createShore(quay())
  const z = -8960

  it('물가까지의 거리를 부호와 함께 낸다(물이 +)', () => {
    expect(shore.distance(-8960, z)).toBeCloseTo(-10, 1)
    expect(shore.distance(-8947, z)).toBeCloseTo(3, 1)
  })
  it('거리를 적어 두지 않은 블록은 모두 땅이거나 모두 물이다', () => {
    expect(shore.distance(-8850, z)).toBe(32)
    expect(shore.distance(0, 0)).toBe(-32)
  })
  it('물가에서는 안벽 끝까지 제 높이를 지키고, 뭍으로 들어가면 지형을 따른다', () => {
    expect(shore.height(-8951, z, 1.1)).toBeCloseTo(2.5, 2)
    expect(shore.height(-8965, z, 1.1)).toBe(1.1)
    expect(shore.height(-8961, z, 1.1)).toBeGreaterThan(1.1)
  })
})
