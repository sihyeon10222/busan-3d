import { describe, expect, it } from 'vitest'
import { sproutsAt, type DensityMap, type Sprout } from './scatter'

/** 10 x 10m. 서쪽 절반만 심고, 높이는 동쪽으로 1m에 0.1m씩 오른다. */
const map = (per_m2 = 4): DensityMap => {
  const mix = new Uint8Array(100)
  for (let k = 0; k < 100; k++) mix[k] = k % 10 < 5 ? 1 : 0
  return {
    origin: [100, 200],
    size: [10, 10],
    mixes: [
      {
        per_m2,
        items: [
          { proto: 3, weight: 1, scale: [0.8, 1.2], color: [1, 1, 1] },
          { proto: 5, weight: 3, scale: [1, 1], color: [1, 1, 1] },
        ],
      },
    ],
    mix,
    amount: new Uint8Array(100).fill(255),
    height: (i) => i * 0.1,
  }
}
const all = (m: DensityMap) => {
  const out: Sprout[] = []
  for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) sproutsAt(m, i, j, out)
  return out
}

describe('식생 뿌리기', () => {
  it('몇 번을 만들어도 같은 자리에 난다', () => expect(all(map())).toEqual(all(map())))

  it('심은 칸에만, 정한 밀도만큼 난다', () => {
    const p = all(map())
    expect(p).toHaveLength(200)
    expect(Math.max(...p.map((q) => q.x))).toBeLessThan(105)
    expect(all(map(0.5)).length).toBeGreaterThan(10)
    expect(all(map(0.5)).length).toBeLessThan(42)
  })

  it('비중대로 섞고 땅의 높이를 따라간다', () => {
    const p = all(map(40))
    const share = p.filter((q) => q.proto === 5).length / p.length
    expect(share).toBeGreaterThan(0.7)
    expect(share).toBeLessThan(0.8)
    for (const q of p.filter((s) => s.x > 101 && s.x < 104)) expect(q.z).toBeCloseTo((q.x - 100.5) * 0.1, 5)
  })
})
