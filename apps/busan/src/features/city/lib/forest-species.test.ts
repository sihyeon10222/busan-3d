import { describe, expect, it } from 'vitest'
import { SPECIES, hash2, speciesAt, speciesField, valueNoise } from './forest-species'

describe('hash2', () => {
  it('0~1 사이의 값을 내고 같은 자리는 늘 같다', () => {
    for (let x = -60; x <= 60; x += 7)
      for (let y = -60; y <= 60; y += 11) {
        const h = hash2(x, y)
        expect(h).toBeGreaterThanOrEqual(0)
        expect(h).toBeLessThan(1)
        expect(hash2(x, y)).toBe(h)
      }
  })

  it('격자점마다 고르게 흩어진다', () => {
    let sum = 0
    let n = 0
    for (let x = -50; x < 50; x++)
      for (let y = -50; y < 50; y++) {
        sum += hash2(x, y)
        n++
      }
    expect(sum / n).toBeGreaterThan(0.45)
    expect(sum / n).toBeLessThan(0.55)
  })
})

describe('valueNoise', () => {
  it('격자점에서는 해시 값이고 그 사이는 끊기지 않는다', () => {
    expect(valueNoise(3, -4)).toBeCloseTo(hash2(3, -4), 6)
    for (let t = 0; t < 4; t += 0.01) expect(Math.abs(valueNoise(t + 0.01, 1.3) - valueNoise(t, 1.3))).toBeLessThan(0.03)
  })
})

describe('speciesAt', () => {
  it('도시 전체에서 솔숲과 활엽수림이 한쪽으로 쏠리지 않는다', () => {
    let pine = 0
    let n = 0
    for (let x = -9000; x < 9000; x += 53)
      for (let z = -9000; z < 9000; z += 53) {
        if (speciesAt(x, z, false) === 'pine') pine++
        n++
      }
    expect(pine / n).toBeGreaterThan(0.5)
    expect(pine / n).toBeLessThan(0.8)
  })

  it('태종대 쪽 해안은 솔숲이 더 많다', () => {
    const share = (z0: number, z1: number) => {
      let pine = 0
      let n = 0
      for (let x = -3000; x < 3000; x += 37) for (let z = z0; z < z1; z += 37) if ((n++, speciesAt(x, z, false) === 'pine')) pine++
      return pine / n
    }
    expect(share(6600, 7600)).toBeGreaterThan(share(-3000, -2000) + 0.15)
  })

  it('대숲은 숲 가장자리에만 서고 드물다', () => {
    let bamboo = 0
    let n = 0
    for (let x = -9000; x < 9000; x += 53)
      for (let z = -9000; z < 9000; z += 53) {
        expect(speciesAt(x, z, false)).not.toBe('bamboo')
        if (speciesAt(x, z, true) === 'bamboo') bamboo++
        n++
      }
    expect(bamboo / n).toBeGreaterThan(0.02)
    expect(bamboo / n).toBeLessThan(0.2)
  })

  it('덩어리의 크기가 정한 값 안팎이다: 가까운 두 자리는 대개 같은 갈래다', () => {
    let same = 0
    let n = 0
    for (let x = -5000; x < 5000; x += 211)
      for (let z = -5000; z < 5000; z += 211) {
        if (speciesField(x, z) < SPECIES.pine === speciesField(x + 12, z + 12) < SPECIES.pine) same++
        n++
      }
    expect(same / n).toBeGreaterThan(0.85)
  })
})
