import { describe, expect, it } from 'vitest'
import { DUSK_VIEW, WEST, horizonAir, paintSky, threeTerms, type Rgb } from './twilight'

const W = 64
const H = 360
const paint = (time: 'dusk' | 'night', which: 'light' | 'seen' = 'seen') => {
  const px: [number, number, number][] = []
  paintSky(time, W, H, (i, c) => (px[i] = c), which)
  /** 고도(도)와 방위(동, 남)의 색 */
  return (e: number, x: number, z: number) => {
    const u = Math.floor(((Math.atan2(z, x) / (2 * Math.PI) + 1.5) % 1) * W) % W
    return px[Math.floor((e / 180 + 0.5) * H) * W + u]
  }
}

describe('해가 진 뒤의 하늘', () => {
  it.each(['dusk', 'night'] as const)('수평선의 공기 색이 하늘의 아랫단과 이어진다 (%s)', (time) => {
    const sky = paint(time)
    const air = horizonAir(time)
    for (const [x, z] of [WEST, [-WEST[0], -WEST[1]], [-WEST[1], WEST[0]], [-0.7, 0.7], [0.7, 0.7]]) {
      const r = Math.hypot(x, z)
      const w = ((x * WEST[0] + z * WEST[1]) / r) * 0.5 + 0.5
      const c = sky(0.3, x, z)
      air.far.forEach((e, i) => {
        const v = e + air.side[i] * w + air.glow[i] * w ** 5
        // 세 항으로는 해 쪽에서 30~40도 비낀 방위가 다 맞지 않는다. 고도 2.5도의 색으로 잇던 때는 이 어긋남이 수평선의 밝은 금으로 보였다
        expect(Math.abs(v - c[i]) / Math.max(...c)).toBeLessThan(0.18)
      })
    }
  })

  it.each(['light', 'seen'] as const)('해질녘은 서쪽이 붉고 동쪽이 푸르다 (%s)', (which) => {
    const sky = paint('dusk', which)
    const west = sky(1.5, WEST[0], WEST[1])
    const east = sky(1.5, -WEST[0], -WEST[1])
    expect(west[0]).toBeGreaterThan(west[2] * 2)
    expect(east[2]).toBeGreaterThan(east[0] * 2)
  })

  it('보이는 노을은 화면에서 넘치지 않는다(노출을 곱한 값이 1 아래)', () => {
    const sky = paint('dusk')
    const shown = DUSK_VIEW.sky * 2 ** DUSK_VIEW.exposure
    for (const e of [0.5, 3, 8, 20, 60]) expect(Math.max(...sky(e, WEST[0], WEST[1])) * shown).toBeLessThan(1)
  })

  it('색이 음수가 되지 않는다', () => {
    for (const time of ['dusk', 'night'] as const)
      for (const which of ['light', 'seen'] as const) paintSky(time, W, H, (_, c) => expect(Math.min(...c)).toBeGreaterThan(0), which)
  })
})

describe('방위의 세 항', () => {
  it('반대쪽, 양옆, 해 쪽의 세 값을 그대로 되살린다', () => {
    const at = (w: number): Rgb => (w === 0 ? [0.2, 0.3, 0.5] : w === 0.5 ? [0.3, 0.4, 0.55] : [0.9, 0.8, 0.7])
    const t = threeTerms(at)
    for (const w of [0, 0.5, 1]) at(w).forEach((v, i) => expect(t.far[i] + t.side[i] * w + t.glow[i] * w ** 5).toBeCloseTo(v, 6))
  })

  it('해 쪽이 어두워도 어느 방위에서든 음수의 빛을 만들지 않는다', () => {
    const t = threeTerms((w) => (w === 1 ? [0.02, 0.1, 0.1] : w === 0.5 ? [1.5, 0.5, 0.5] : [0.5, 0.5, 0.5]))
    for (let w = 0; w <= 1; w += 0.05) for (let i = 0; i < 3; i++) expect(t.far[i] + t.side[i] * w + t.glow[i] * w ** 5).toBeGreaterThanOrEqual(0)
  })
})
