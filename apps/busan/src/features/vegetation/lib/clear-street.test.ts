import { describe, expect, it } from 'vitest'
import type { Clearing } from '../../../shared/lib/feature'
import { clearStreet } from './clearing-split'
import type { StreetTrees } from './street-trees'

/** 동쪽으로 선 가로수 줄 */
const row = (xs: number[]): StreetTrees => {
  const four = (f: (x: number) => number[]) => xs.flatMap(f)
  return {
    block: {
      count: xs.length,
      street: true,
      kind: new Uint16Array(xs.length),
      far: new Uint16Array(xs.length),
      pos: new Float32Array(four((x) => [x, 0, 5, 0])),
      scale: new Float32Array(four(() => [1, 1, 1, 0])),
      color: new Uint8Array(xs.length * 4),
    },
    pits: xs.map((x) => ({ x, y: 0, z: 5, angle: 0 })),
  }
}
const eye: Clearing = { x: 0, y: 3, z: 0, dx: 1, dz: 0, radius: 3.5, reach: 9 }

describe('clearStreet', () => {
  it('화각 옆과 앞의 나무만 빼고 보호판도 함께 걷는다', () => {
    const s = clearStreet(row([-30, 0, 8, 30]), [eye])!
    expect([...s.block.pos].filter((_, i) => i % 4 === 0)).toEqual([-30, 30])
    expect(s.pits.map((p) => p.x)).toEqual([-30, 30])
    expect(s.block.street).toBe(true)
  })

  it('비울 자리가 없으면 그대로 둔다', () => {
    const s = row([0])
    expect(clearStreet(s, [])).toBe(s)
    expect(clearStreet(null, [eye])).toBeNull()
  })
})
