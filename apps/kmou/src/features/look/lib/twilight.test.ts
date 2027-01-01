import { describe, expect, it } from 'vitest'
import { WEST, paintSky } from './twilight'

const W = 64
const H = 360
const paint = (time: 'dusk' | 'night') => {
  const px: [number, number, number][] = []
  paintSky(time, W, H, (i, c) => (px[i] = c))
  /** 고도(도)와 방위(동, 남)의 색 */
  return (e: number, x: number, z: number) => {
    const u = Math.floor(((Math.atan2(z, x) / (2 * Math.PI) + 1.5) % 1) * W) % W
    return px[Math.floor((e / 180 + 0.5) * H) * W + u]
  }
}

describe('해가 진 뒤의 하늘', () => {
  it('해질녘은 서쪽이 붉고 동쪽이 푸르다', () => {
    const sky = paint('dusk')
    const west = sky(1.5, WEST[0], WEST[1])
    const east = sky(1.5, -WEST[0], -WEST[1])
    expect(west[0]).toBeGreaterThan(west[2] * 2)
    expect(east[2]).toBeGreaterThan(east[0] * 2)
  })

  it('색이 음수가 되지 않는다', () => {
    for (const time of ['dusk', 'night'] as const) paintSky(time, W, H, (_, c) => expect(Math.min(...c)).toBeGreaterThan(0))
  })
})
