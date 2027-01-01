import { describe, expect, it } from 'vitest'
import { tileMasks, tilesPerSide } from './mask-tiles'

describe('창틀 원형 깔아 넣기', () => {
  it('한도 안이면 그대로 쌓고, 넘으면 한 층에 여러 장을 깐다', () => {
    expect(tilesPerSide(200, 256)).toBe(1)
    expect(tilesPerSide(256, 256)).toBe(1)
    expect(tilesPerSide(471, 256)).toBe(2)
    expect(tilesPerSide(875, 256)).toBe(2)
    expect(tilesPerSide(1025, 256)).toBe(3)
    expect(tilesPerSide(875, 2048)).toBe(1)
  })

  it('원형마다 제 칸에 그대로 들어가고 층 수가 한도 안으로 준다', () => {
    const n = 11
    const px = 4
    const src = new Uint8Array(n * px * px)
    // 화소 값에 원형 번호와 자리를 적어 둔다
    for (let i = 0; i < n; i++) for (let k = 0; k < px * px; k++) src[i * px * px + k] = i * 16 + k
    const side = 2
    const { data, size, layers } = tileMasks(src, n, px, side)
    expect([size, layers]).toEqual([8, 3])
    expect(data.length).toBe(8 * 8 * 3)
    for (let i = 0; i < n; i++) {
      const layer = Math.floor(i / 4)
      const col = (i % 4) % side
      const row = Math.floor((i % 4) / side)
      for (let y = 0; y < px; y++)
        for (let x = 0; x < px; x++) expect(data[layer * size * size + (row * px + y) * size + col * px + x]).toBe(i * 16 + y * px + x)
    }
    // 마지막 층의 남는 칸은 비어 있다
    expect(data[2 * 64 + 4 * 8 + 4]).toBe(0)
  })
})
