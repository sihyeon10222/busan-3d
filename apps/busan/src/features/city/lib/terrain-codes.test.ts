import { expect, it } from 'vitest'
import { decodeTerrain } from './terrain-codes'

const size = 5
const heights = Uint16Array.from({ length: size * size }, (_, i) => (i * 7919) % 12000)
const split = (codes: number[]) => Uint8Array.from([...codes.map((c) => c & 255), ...codes.map((c) => (c >> 8) & 255)])

it('가로 차와 평면 차가 같은 높이로 풀린다', () => {
  const at = (x: number, y: number) => (x < 0 || y < 0 ? 0 : heights[y * size + x])
  const cells = Array.from(heights, (z, i) => [z, i % size, Math.floor(i / size)])
  const across = cells.map(([z, x, y]) => (z - at(x - 1, y)) & 65535)
  const plane = cells.map(([z, x, y]) => {
    const d = ((z - (at(x - 1, y) + at(x, y - 1) - at(x - 1, y - 1))) << 16) >> 16
    return ((d << 1) ^ (d >> 15)) & 65535
  })
  expect(decodeTerrain(split(across), size, 'x')).toEqual(heights)
  expect(decodeTerrain(split(plane), size, 'plane')).toEqual(heights)
})
