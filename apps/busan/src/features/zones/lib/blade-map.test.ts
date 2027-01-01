import { describe, expect, it } from 'vitest'
import type { Container } from '../../../shared/lib/container'
import { lawnMap } from './blade-map'

/** 0.5m 격자 16 x 16칸(8m 네모). 북동쪽 4m 네모에만 잔디가 있고 땅은 동쪽으로 갈수록 높다 */
const sample = () => {
  const n = 16
  const h = new Uint16Array(n * n)
  const b = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      h[j * n + i] = (4 + i * 0.5) * 400
      b[(j * n + i) * 4] = i >= 8 && j >= 8 ? 255 : 0
    }
  return lawnMap({
    head: { sections: [], lawn: { origin: [100, 200], size: [n, n], step: 0.5 } },
    data: { h, b, d: new Uint8Array(n * n) },
  } as unknown as Container)
}

describe('lawnMap', () => {
  it('땅 높이는 남서쪽 모서리에서 잰 칸의 값이다', () => {
    const m = sample()
    expect(m.heightAt(100.1, 200.1)).toBeCloseTo(0)
    expect(m.heightAt(103.2, 207)).toBeCloseTo(3)
  })

  it('격자 밖은 가장자리의 높이를 준다', () => {
    expect(sample().heightAt(500, 100)).toBeCloseTo(7.5)
  })

  it('잔디가 있는 네모만 심는다', () => {
    const m = sample()
    expect(m.planted(104, 204, 4)).toBe(true)
    expect(m.planted(106, 206, 1)).toBe(true)
    expect(m.planted(100, 200, 4)).toBe(false)
    expect(m.planted(100, 200, 8)).toBe(true)
    expect(m.planted(-50, -50, 8)).toBe(false)
  })
})
