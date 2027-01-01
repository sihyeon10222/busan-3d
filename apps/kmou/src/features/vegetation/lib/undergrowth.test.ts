import { expect, test } from 'vitest'
import { FAR_KINDS, IN_WOODS, NO_SHRUB, type TreeBlock } from './tree-block'
import { undergrowth } from './undergrowth'

const trees: TreeBlock = {
  count: 3,
  pos: new Float32Array([0, 0, 0, 0.5, 10, 0, 0, 2.5, 20, 0, 0, 4.1]),
  scale: new Float32Array(12).fill(1),
  color: new Uint8Array([0, 0, 0, IN_WOODS, 0, 0, 0, IN_WOODS + 2, 0, 0, 0, 2]),
  kind: new Uint16Array([0, 1 + NO_SHRUB, 2]),
  far: new Uint16Array(3),
}

test('덤불은 숲 나무 곁에만, 길에 걸리지 않는 자리에만 선다', () => {
  const s = undergrowth(trees, ['pine_a', 'shrub_a', 'shrub_b'], () => 7)
  expect(s.count).toBe(1)
  const r = Math.hypot(s.pos[0], s.pos[2])
  expect(r).toBeGreaterThanOrEqual(1.6)
  expect(r).toBeLessThanOrEqual(3.2)
  expect(s.pos[1]).toBe(7)
  expect([1, 2]).toContain(s.kind[0])
  expect(s.color[3]).toBe(s.kind[0] + IN_WOODS)
  expect(FAR_KINDS[s.far[0]]).toBe('none')
})
