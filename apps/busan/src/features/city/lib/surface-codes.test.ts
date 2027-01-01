import { describe, expect, it } from 'vitest'
import { decalBounds } from './decal-bounds'
import { headingOf, packClass, surfFits, unpackClass, unpackSurf } from './surface-codes'

describe('unpackSurf', () => {
  it('층마다 쌓인 세 장을 한 화소의 R, G, B로 모은다', () => {
    // 2x2 화소 두 층: 층 l의 밝기는 10 + l, 가로 기울기는 20 + l, 세로 기울기는 30 + l
    const size = 2
    const n = size * size
    const gray = new Uint8Array(n * 3 * 2 * 4)
    for (let l = 0; l < 2; l++) for (let c = 0; c < 3; c++) for (let k = 0; k < n; k++) gray[((l * 3 + c) * n + k) * 4] = (c + 1) * 10 + l
    const out = unpackSurf(gray, size, 2)
    expect([...out.subarray(0, 4)]).toEqual([10, 20, 30, 255])
    expect([...out.subarray(n * 4, n * 4 + 4)]).toEqual([11, 21, 31, 255])
    expect(out.length).toBe(n * 4 * 2)
  })
})

describe('surfFits', () => {
  it('층을 세로로 쌓은 제 크기만 받는다', () => {
    expect(surfFits(512, 12288, 512, 8)).toBe(true)
  })
  it('장치의 그림 한도(8192)에 맞춰 줄어든 그림은 받지 않는다', () => {
    expect(surfFits(340, 8192, 512, 8)).toBe(false)
  })
})

describe('headingOf', () => {
  it('0은 동쪽, 16은 남쪽(three의 +z)', () => {
    expect(headingOf(0)[0]).toBeCloseTo(1)
    expect(headingOf(16)[1]).toBeCloseTo(1)
    expect(headingOf(8)[0]).toBeCloseTo(Math.SQRT1_2)
  })
})

describe('분류와 부지 갈래', () => {
  it('한 바이트에 담았다 풀면 그대로다', () => {
    for (const cls of [0, 9, 14, 18]) for (const lot of [0, 1, 2]) expect(unpackClass(packClass(cls, lot))).toEqual({ cls, lot })
  })
  it('8비트 안에 든다', () => {
    expect(packClass(18, 7)).toBeLessThan(256)
  })
})

describe('decalBounds', () => {
  it('점들의 가운데에 놓이고 네모의 크기만큼 넉넉하다', () => {
    const pos = new Uint16Array([0, 100, 0, 3, 65535, 100, 65535, 5])
    const s = decalBounds(pos)
    expect(s.center.x).toBeCloseTo(0.5)
    expect(s.center.z).toBeCloseTo(0.5)
    expect(s.radius).toBeGreaterThan(Math.SQRT1_2)
    expect(s.radius).toBeLessThan(0.72)
  })
})
