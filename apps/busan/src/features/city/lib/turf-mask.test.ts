import { describe, expect, it } from 'vitest'
import { packClass } from './surface-codes'
import { fillTurfMask, isLawn, isNatural } from './turf-mask'

const grid = (size: number, at: (x: number, y: number) => number) => {
  const px = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) px[(y * size + x) * 4] = at(x, y)
  return px
}

describe('fillTurfMask', () => {
  it('맨땅 안은 255, 포장 안은 0, 곧은 경계에서는 반을 지난다', async () => {
    const px = grid(16, (x) => (x < 8 ? 7 : packClass(14, 2)))
    await fillTurfMask(px, 16)
    const a = (x: number) => px[(8 * 16 + x) * 4 + 3]
    expect(a(2)).toBe(255)
    expect(a(13)).toBe(0)
    expect(a(7)).toBeGreaterThan(127)
    expect(a(8)).toBeLessThan(128)
    expect(a(7) + a(8)).toBeCloseTo(255, -1)
  })
  it('빨강, 초록, 파랑은 건드리지 않는다', async () => {
    const px = grid(8, () => 7)
    px[1] = 90
    await fillTurfMask(px, 8)
    expect([px[0], px[1], px[2]]).toEqual([7, 90, 0])
  })
})

describe('분류', () => {
  it('부지의 갈래가 섞여 있어도 번호를 읽는다', () => {
    expect(isLawn(packClass(7, 0))).toBe(true)
    expect(isNatural(packClass(14, 1))).toBe(false)
    expect(isNatural(packClass(2, 0))).toBe(false)
  })
})
