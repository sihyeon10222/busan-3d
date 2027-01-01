import { describe, expect, it } from 'vitest'
import type { Container } from '../../../shared/lib/container'
import { decodeFloor, floorOf, tileAt } from './floor-grid'

const SIDE = 5
/** 굽는 쪽(bake_heights.py의 pack)과 같은 식 */
const packed = (q: number[]): Container => {
  const at = (i: number, j: number) => (i < 0 || j < 0 ? 0 : q[i * SIDE + j])
  const z = new Uint8Array(q.length * 2)
  for (let i = 0; i < SIDE; i++)
    for (let j = 0; j < SIDE; j++) {
      const r = ((at(i, j) - at(i, j - 1) - at(i - 1, j) + at(i - 1, j - 1)) << 16) >> 16
      const f = ((r << 1) ^ (r >> 31)) & 0xffff
      z[i * SIDE + j] = f & 255
      z[q.length + i * SIDE + j] = f >> 8
    }
  return { head: { sections: [], side: SIDE, step: 2, unit: 50, base: 20 }, data: { z } } as unknown as Container
}

describe('걷는 바닥의 높이', () => {
  // 남으로 1칸에 1m씩 오르는 비탈. 맨 아랫줄 동쪽 끝은 물, 큰 턱도 하나 둔다
  const q = Array.from({ length: SIDE * SIDE }, (_, k) => (20 + Math.floor(k / SIDE)) * 50)
  q[SIDE * SIDE - 1] = 0
  q[2] = 60000
  const t = decodeFloor(packed(q))

  it('굽는 쪽이 접은 값을 그대로 되돌린다', () => {
    expect([...t.v]).toEqual(q)
  })
  it('네 점을 섞어 읽는다', () => {
    expect(floorOf(t, 0, 2)).toBeCloseTo(1, 5)
    expect(floorOf(t, 3, 5)).toBeCloseTo(2.5, 5)
  })
  it('물에 걸친 칸은 모른다고 답한다', () => {
    expect(floorOf(t, 7, 7)).toBeNull()
  })
  it('타일의 이름과 북서쪽 모서리를 찾는다', () => {
    expect(tileAt(-4706, 865)).toEqual({ id: 'x04_y08', west: -5000, north: 0 })
    expect(tileAt(10, -10)).toEqual({ id: 'x09_y09', west: 0, north: -1000 })
  })
})
