import { describe, expect, it } from 'vitest'
import { encodeBlocks, encodeWithMips, halveRgba, type BlockFormat } from './block-encode'

const STEPS = [2, 8, 5, 17, 9, 29, 13, 42, 18, 60, 24, 80, 33, 106, 47, 183]
const clamp = (v: number) => Math.min(255, Math.max(0, v))

/** 규격대로 한 블록을 푼다(시험용). 화소 차례는 y * 4 + x */
const open = {
  etc2(b: Uint8Array) {
    const diff = (b[3] >> 1) & 1
    const flip = b[3] & 1
    const base = [0, 1].map((h) =>
      [0, 1, 2].map((c) => {
        if (!diff) return (h ? b[c] & 15 : b[c] >> 4) * 17
        const v = (b[c] >> 3) + (h ? ((b[c] & 7) << 29) >> 29 : 0)
        // 벗어나면 ETC2의 다른 방식으로 읽힌다
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(31)
        return (v << 3) | (v >> 2)
      }),
    )
    const table = [b[3] >> 5, (b[3] >> 2) & 7]
    return Array.from({ length: 16 }, (_, i) => {
      const [x, y] = [i % 4, i >> 2]
      const h = flip ? y >> 1 : x >> 1
      const at = x * 4 + y
      const msb = (((b[4] << 8) | b[5]) >> at) & 1
      const lsb = (((b[6] << 8) | b[7]) >> at) & 1
      const m = STEPS[table[h] * 2 + lsb] * (msb ? -1 : 1)
      return base[h].map((v) => clamp(v + m))
    })
  },
  bc1(b: Uint8Array) {
    const [c0, c1] = [b[0] | (b[1] << 8), b[2] | (b[3] << 8)]
    const rgb = (c: number) => [((c >> 11) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31]
    const [p, q] = [rgb(c0), rgb(c1)]
    const mix = (k: number) => p.map((v, i) => v + (q[i] - v) * k)
    const colors = c0 > c1 ? [p, q, mix(1 / 3), mix(2 / 3)] : [p, q, mix(0.5), [0, 0, 0]]
    return Array.from({ length: 16 }, (_, i) => colors[(b[4 + (i >> 2)] >> ((i % 4) * 2)) & 3])
  },
}

const image = (f: (x: number, y: number) => number[], n = 16) =>
  Uint8Array.from({ length: n * n * 4 }, (_, i) => (i % 4 === 3 ? 255 : clamp(Math.round(f((i >> 2) % n, Math.floor((i >> 2) / n))[i % 4]))))

/** 한 화소 한 채널의 평균 제곱근 오차 */
const rms = (px: Uint8Array, format: BlockFormat, n = 16) => {
  const out = encodeBlocks(px, n, n, format)
  let sum = 0
  for (let k = 0; k < out.length / 8; k++) {
    const got = open[format](out.subarray(k * 8, k * 8 + 8))
    const [bx, by] = [(k % (n / 4)) * 4, Math.floor(k / (n / 4)) * 4]
    got.forEach((c, i) => c.forEach((v, q) => (sum += (v - px[((by + (i >> 2)) * n + bx + (i % 4)) * 4 + q]) ** 2)))
  }
  return Math.sqrt(sum / (n * n * 3))
}

describe.each(['etc2', 'bc1'] as const)('%s 블록 압축', (format) => {
  it('고른 색은 거의 그대로다', () => {
    for (const c of [
      [0, 0, 0],
      [255, 255, 255],
      [200, 40, 30],
      [17, 133, 90],
    ])
      expect(
        rms(
          image(() => c),
          format,
        ),
      ).toBeLessThan(5)
  })
  it('부드러운 변화와 밝기만 다른 글자를 지킨다', () => {
    expect(
      rms(
        image((x, y) => [x * 9 + 40, y * 9 + 40, 120]),
        format,
      ),
    ).toBeLessThan(9)
    expect(
      rms(
        image((x) => (x % 5 < 2 ? [240, 240, 240] : [20, 20, 20])),
        format,
      ),
    ).toBeLessThan(8)
  })
  it('밉은 1화소까지 이어지고 크기가 블록 수와 맞는다', () => {
    const { mips } = encodeWithMips(
      image((x) => [x, 0, 0], 32),
      32,
      32,
      format,
      true,
    )
    expect(mips.map((m) => m.length)).toEqual([512, 128, 32, 8, 8, 8])
  })
})

it('sRGB 그림의 밉은 밝기로 평균한다', () => {
  const px = Uint8Array.from([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255])
  expect(halveRgba(px, 2, 2, false).px[0]).toBe(128)
  expect(halveRgba(px, 2, 2, true).px[0]).toBe(180)
})
