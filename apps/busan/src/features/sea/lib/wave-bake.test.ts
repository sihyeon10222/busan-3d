import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SIZE, bakeWaveLoop, fitModes, loopSpeed, waveFrame, type WaveTile } from './wave-bake'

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

describe('작은 그림에 맞추기', () => {
  const slope2 = (tile: WaveTile) => tile.modes.reduce((sum, [i, j, a]) => sum + (a * a * (i * i + j * j) * ((2 * Math.PI) / tile.period) ** 2) / 2, 0)

  it('한 변 128에는 모든 물결이 담긴다', () => {
    for (const tile of tiles) {
      const fit = fitModes(tile, 128)
      expect(fit.tile.modes.length).toBe(tile.modes.length)
      expect(fit.dropped).toBe(0)
    }
  })

  it('한 변 64에서는 화소 셋보다 짧은 물결을 빼고, 뺀 만큼의 기울기 분산을 돌려준다', () => {
    for (const tile of tiles) {
      const fit = fitModes(tile, 64)
      expect(fit.tile.modes.length).toBeLessThan(tile.modes.length)
      expect(Math.max(...fit.tile.modes.map(([i, j]) => Math.max(Math.abs(i), Math.abs(j))))).toBeLessThanOrEqual(64 * 0.32)
      expect(slope2(fit.tile) + fit.dropped).toBeCloseTo(slope2(tile), 9)
    }
  })

  it('줄인 그림의 거칠기(기울기 제곱의 평균)가 큰 그림과 비슷하다', () => {
    // 마루를 모으는 단계가 기울기를 조금 바꾸므로 정확히 같지는 않다
    const tile = tiles[2]
    const big = bakeWaveLoop(tile, 128).variance
    const small = bakeWaveLoop(tile, 64).variance
    expect(small / big).toBeGreaterThan(0.8)
    expect(small / big).toBeLessThan(1.25)
  })
})
