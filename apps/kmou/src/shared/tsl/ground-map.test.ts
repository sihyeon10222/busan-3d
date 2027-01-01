import { describe, expect, it } from 'vitest'
import { CANOPY, paintCanopy } from './ground-map'

const at = (px: Uint8Array, x: number, z: number, c: number) => px[(Math.floor(z - CANOPY.z) * CANOPY.size + Math.floor(x - CANOPY.x)) * 4 + c]

describe('잎이 떨어지는 자리', () => {
  it('갈래마다 제 칸에, 줄기에서 멀수록 옅게 칠한다', () => {
    const px = paintCanopy(new Uint8Array(CANOPY.size ** 2 * 4), [
      [0, 0, 5, 'broad'],
      [100, 40, 4, 'pine'],
    ])
    expect(at(px, 0, 0, 0)).toBeGreaterThan(at(px, 3, 0, 0))
    expect(at(px, 3, 0, 0)).toBeGreaterThan(0)
    expect(at(px, 6, 0, 0)).toBe(0)
    expect(at(px, 0, 0, 1)).toBe(0)
    expect(at(px, 100, 40, 1)).toBeGreaterThan(0)
  })

  it('겹친 나무는 더 짙고, 그림 밖의 나무는 건너뛴다', () => {
    const one = paintCanopy(new Uint8Array(CANOPY.size ** 2 * 4), [[0, 0, 5, 'broad']])
    const two = paintCanopy(new Uint8Array(CANOPY.size ** 2 * 4), [
      [0, 0, 5, 'broad'],
      [1, 0, 5, 'broad'],
      [5000, 0, 5, 'broad'],
      [CANOPY.x + CANOPY.size, 0, 5, 'broad'],
    ])
    expect(at(two, 0, 0, 0)).toBeGreaterThan(at(one, 0, 0, 0))
  })
})
