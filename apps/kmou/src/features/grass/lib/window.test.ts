import { describe, expect, it } from 'vitest'
import { COVERAGE, cellOf, corner, plot } from './window'

const layer = { reach: 8, density: 9 }

describe('풀을 심는 네모', () => {
  it('네모 안의 칸마다 포기가 하나씩이다', () => {
    const { side } = plot(layer)
    const first: [number, number] = [-7, 13]
    const cells = new Set(Array.from({ length: side * side }, (_, i) => cellOf(i, first, side).join()))
    expect(cells.size).toBe(side * side)
    for (const c of cells) {
      const [x, z] = c.split(',').map(Number)
      expect(x - first[0]).toBeGreaterThanOrEqual(0)
      expect(x - first[0]).toBeLessThan(side)
      expect(z - first[1]).toBeLessThan(side)
    }
  })

  it('한 칸 움직여도 네모에 남은 포기는 제 칸을 지킨다', () => {
    const { side } = plot(layer)
    let moved = 0
    for (let i = 0; i < side * side; i++) if (cellOf(i, [4, 4], side).join() !== cellOf(i, [5, 4], side).join()) moved++
    expect(moved).toBe(side)
  })

  it('보이는 부채꼴이 네모에 든다', () => {
    const p = plot(layer)
    for (let a = 0; a < 6.28; a += 0.37) {
      const ahead: [number, number] = [Math.cos(a), Math.sin(a)]
      const first = corner([100, -40], ahead, layer.reach, p)
      for (const turn of [-0.54, 0, 0.54])
        for (const d of [0.2, layer.reach]) {
          const at = [100 + Math.cos(a + turn) * d, -40 + Math.sin(a + turn) * d]
          at.forEach((v, k) => {
            const c = v / p.cell - first[k]
            expect(c).toBeGreaterThan(0)
            expect(c).toBeLessThan(p.side)
          })
        }
    }
    expect(p.side * p.cell).toBeGreaterThan(layer.reach * COVERAGE)
  })
})
