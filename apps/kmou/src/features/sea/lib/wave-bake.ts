import { DataUtils } from 'three/webgpu'

/** scripts/web/bake_waves.py가 쓴 물결 판. modes = [x 격자 번호, z 격자 번호, 진폭 m, 처음 위상] */
export interface WaveTile {
  /** 한 판의 너비(m) */
  period: number
  /** 되풀이되는 시간(초) */
  loop: number
  /** 마루 쪽으로 물이 모이는 정도 */
  chop: number
  modes: [number, number, number, number][]
}

export const SIZE = 128
export const FRAMES = 64
const G = 9.81
const TAU = 2 * Math.PI

/** 파장마다의 실제 빠르기(w^2 = gk)를 되풀이 시간에 정확히 맞는 가장 가까운 값으로 맞춘다. 그래야 마지막 장면이 처음으로 이어진다. */
export const loopSpeed = (k: number, loop: number) => {
  const base = TAU / loop
  return Math.max(1, Math.round(Math.sqrt(G * k) / base)) * base
}

const wrap = (i: number) => ((i % SIZE) + SIZE) % SIZE

/** Catmull-Rom 보간의 네 무게 */
const cubic = (f: number, w: Float32Array) => {
  w[0] = ((-0.5 * f + 1) * f - 0.5) * f
  w[1] = (1.5 * f - 2.5) * f * f + 1
  w[2] = ((-1.5 * f + 2) * f + 0.5) * f
  w[3] = (0.5 * f - 0.5) * f * f
}

/**
 * 한 시각의 물결 판. 반환: 화소마다 (기울기 x, 기울기 z, 높이 m, 기울기 제곱).
 * 사인파를 더한 뒤, 물이 마루 쪽으로 모이는 수평 이동(트로코이드 물결)을 되짚어 마루는 뾰족하고 골은 평평하게 만든다.
 * 사인파만 더하면 물결이 둥글어 젤리처럼 보인다.
 */
export const waveFrame = (tile: WaveTile, t: number): Float32Array => {
  const n = SIZE * SIZE
  const w = TAU / tile.period
  // 높이, 기울기 x·z, 이동 x·z, 이동의 도함수 xx·zz·xz
  const f = Array.from({ length: 8 }, () => new Float32Array(n))
  const cos = Float32Array.from({ length: SIZE }, (_, i) => Math.cos((TAU * i) / SIZE))
  const sin = Float32Array.from({ length: SIZE }, (_, i) => Math.sin((TAU * i) / SIZE))
  for (const [i, j, a, start] of tile.modes) {
    const l = Math.hypot(i, j)
    const ph = start - loopSpeed(w * l, tile.loop) * t
    const cp = Math.cos(ph) * a
    const sp = Math.sin(ph) * a
    for (let z = 0; z < SIZE; z++) {
      let q = wrap(j * z)
      const di = wrap(i)
      const row = z * SIZE
      for (let x = 0; x < SIZE; x++) {
        const c = cos[q] * cp - sin[q] * sp
        const s = sin[q] * cp + cos[q] * sp
        const o = row + x
        f[0][o] += c
        f[1][o] -= s * i * w
        f[2][o] -= s * j * w
        f[3][o] -= (s * i) / l
        f[4][o] -= (s * j) / l
        f[5][o] -= (c * w * i * i) / l
        f[6][o] -= (c * w * j * j) / l
        f[7][o] -= (c * w * i * j) / l
        q += di
        if (q >= SIZE) q -= SIZE
      }
    }
  }
  const out = new Float32Array(n * 4)
  const wx = new Float32Array(4)
  const wz = new Float32Array(4)
  const v = new Float32Array(8)
  const texel = SIZE / tile.period
  for (let z = 0; z < SIZE; z++) {
    for (let x = 0; x < SIZE; x++) {
      const o = z * SIZE + x
      const px = x - f[3][o] * tile.chop * texel
      const pz = z - f[4][o] * tile.chop * texel
      const ix = Math.floor(px)
      const iz = Math.floor(pz)
      cubic(px - ix, wx)
      cubic(pz - iz, wz)
      v.fill(0)
      for (let b = 0; b < 4; b++) {
        const row = wrap(iz + b - 1) * SIZE
        for (let a = 0; a < 4; a++) {
          const k = wx[a] * wz[b]
          const q = row + wrap(ix + a - 1)
          v[0] += f[0][q] * k
          v[1] += f[1][q] * k
          v[2] += f[2][q] * k
          v[5] += f[5][q] * k
          v[6] += f[6][q] * k
          v[7] += f[7][q] * k
        }
      }
      const mx = 1 + v[5] * tile.chop
      const mz = 1 + v[6] * tile.chop
      const m = v[7] * tile.chop
      const det = Math.max(0.25, mx * mz - m * m)
      const sx = (mz * v[1] - m * v[2]) / det
      const sz = (mx * v[2] - m * v[1]) / det
      out.set([sx, sz, v[0], sx * sx + sz * sz], o * 4)
    }
  }
  return out
}

export interface WaveLoop {
  /** 장면들을 이어 붙인 반정밀도 그림 배열 */
  pixels: Uint16Array<ArrayBuffer>
  /** 기울기 제곱의 전체 평균. 물결을 읽지 않는 먼 곳이 이 값을 대신 쓴다 */
  variance: number
}

/** 한 바퀴의 모든 장면을 만든다. */
export const bakeWaveLoop = (tile: WaveTile): WaveLoop => {
  const pixels = new Uint16Array(SIZE * SIZE * 4 * FRAMES)
  let sum = 0
  for (let k = 0; k < FRAMES; k++) {
    const f = waveFrame(tile, (k / FRAMES) * tile.loop)
    const at = k * SIZE * SIZE * 4
    for (let i = 0; i < f.length; i++) pixels[at + i] = DataUtils.toHalfFloat(f[i])
    for (let i = 3; i < f.length; i += 4) sum += f[i]
  }
  return { pixels, variance: sum / (SIZE * SIZE * FRAMES) }
}
