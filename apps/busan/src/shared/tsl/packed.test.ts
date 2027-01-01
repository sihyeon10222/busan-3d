import { describe, expect, it } from 'vitest'
import { PACKED } from './packed'

describe('packedUint', () => {
  it.each([8, 16] as const)('정규화했다가 되돌려도 %i비트의 모든 정수가 그대로다', (bits) => {
    const max = PACKED[bits]
    const wrong: number[] = []
    for (let v = 0; v <= max; v++) if (Math.round(Math.fround(Math.fround(v / max) * max)) !== v) wrong.push(v)
    expect(wrong).toEqual([])
  })
})
