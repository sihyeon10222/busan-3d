import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SIZE, loopSpeed, waveFrame, type WaveTile } from './wave-bake'

const { tiles } = JSON.parse(readFileSync(new URL('../../../../public/data/sea/waves.json', import.meta.url), 'utf8')) as { tiles: WaveTile[] }

describe('물결 판', () => {
  it('한 바퀴를 돌면 처음 모습으로 이어진다', () => {
    for (const tile of tiles) {
      const a = waveFrame(tile, 0)
      const b = waveFrame(tile, tile.loop)
      expect(Math.max(...a.map((v, i) => Math.abs(v - b[i])))).toBeLessThan(1e-3)
    }
  })

  it('판의 양 끝이 이음매 없이 이어진다', () => {
    for (const tile of tiles) {
      const f = waveFrame(tile, 1.7)
      const height = (x: number, z: number) => f[(z * SIZE + x) * 4 + 2]
      let seam = 0
      let inner = 0
      for (let z = 0; z < SIZE; z++) {
        seam = Math.max(seam, Math.abs(height(0, z) - height(SIZE - 1, z)))
        inner = Math.max(inner, Math.abs(height(64, z) - height(63, z)))
      }
      expect(seam).toBeLessThan(inner * 2)
    }
  })

  it('물을 마루로 모으면 마루가 골보다 날카롭게 굽는다', () => {
    // 불규칙한 물결에서는 높이의 분포가 아니라 굽은 정도의 분포가 한쪽으로 치우친다
    const lean = (tile: WaveTile) => {
      const c: number[] = []
      const at = (i: number) => (i + SIZE) % SIZE
      for (let k = 0; k < 4; k++) {
        const f = waveFrame(tile, (k / 4) * tile.loop)
        const h = (x: number, z: number) => f[(at(z) * SIZE + at(x)) * 4 + 2]
        for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) c.push(4 * h(x, z) - h(x - 1, z) - h(x + 1, z) - h(x, z - 1) - h(x, z + 1))
      }
      const moment = (n: number) => c.reduce((t, v) => t + v ** n, 0) / c.length
      return moment(3) / moment(2) ** 1.5
    }
    for (const tile of tiles) expect(lean(tile) - lean({ ...tile, chop: 0 })).toBeGreaterThan(0.1)
  })

  it('파장이 길수록 빠르고, 되풀이 시간의 정수배로만 움직인다', () => {
    const k = 0.5
    const w = loopSpeed(k, 25)
    expect((w * 25) / (2 * Math.PI)).toBeCloseTo(Math.round((w * 25) / (2 * Math.PI)), 6)
    expect(w / k).toBeGreaterThan(loopSpeed(4, 25) / 4)
  })
})
