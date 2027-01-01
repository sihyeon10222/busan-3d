import { describe, expect, it } from 'vitest'
import type { Clearing } from '../../../shared/lib/feature'
import { splitByClearings } from './clearing-split'
import type { TreeBlock } from './tree-block'

/** x축을 따라 10m마다 선 나무 다섯 그루 */
const row = (): TreeBlock => ({
  count: 5,
  kind: Uint16Array.from([0, 1, 2, 3, 4]),
  far: new Uint16Array(5),
  pos: Float32Array.from([0, 1, 2, 3, 4].flatMap((i) => [i * 10, 2, 0, 0])),
  scale: new Float32Array(20).fill(1),
  color: new Uint8Array(20),
})
const ring = (x: number, zone?: string): Clearing => ({ x, y: 4, z: 0, dx: 0, dz: -1, radius: 2, reach: 0, zone })

describe('splitByClearings', () => {
  it('빈터가 없으면 그대로 둔다', () => {
    const b = row()
    expect(splitByClearings(b, []).stay).toBe(b)
  })

  it('늘 비우는 자리의 나무는 버리고, 구역의 자리는 구역마다 따로 묶는다', () => {
    const s = splitByClearings(row(), [ring(0), ring(10, 'bukhang'), ring(30, 'seomyeon')])
    expect([...s.stay!.kind]).toEqual([2, 4])
    expect([...s.yield].map(([k, b]) => [k, ...b.kind])).toEqual([
      ['bukhang', 1],
      ['seomyeon', 3],
    ])
    expect(s.yield.get('seomyeon')!.pos[0]).toBe(30)
  })

  it('두 빈터에 모두 걸리면 늘 비우는 쪽이 이긴다', () => {
    const s = splitByClearings(row(), [ring(10, 'bukhang'), ring(10)])
    expect(s.yield.size).toBe(0)
    expect(s.stay!.count).toBe(4)
  })
})
