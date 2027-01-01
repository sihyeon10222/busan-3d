import { expect, it } from 'vitest'
import { shrinkLayers } from './shrink-layers'

it('층을 섞지 않고 칸마다 평균한다', () => {
  // 4x2 두 층. 층마다 왼쪽 2x2는 a, 오른쪽 2x2는 b
  const layer = (a: number, b: number) => Array.from({ length: 8 }, (_, i) => Array(4).fill(i % 4 < 2 ? a : b) as number[]).flat()
  const out = shrinkLayers(Uint8Array.from([...layer(10, 30), ...layer(50, 90)]), 4, 2, 2, 2)
  expect(Array.from(out).filter((_, i) => i % 4 === 0)).toEqual([10, 30, 50, 90])
})

it('나누지 않으면 받은 배열을 그대로 준다', () => {
  const a = new Uint8Array(16)
  expect(shrinkLayers(a, 2, 2, 1, 1)).toBe(a)
})
