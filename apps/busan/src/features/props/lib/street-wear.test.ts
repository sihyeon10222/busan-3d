import { describe, expect, it } from 'vitest'
import { rollAt, wearOf } from './street-wear'

describe('웃옷의 색', () => {
  const all = Array.from({ length: 1000 }, (_, i) => wearOf(i / 1000))
  it('열에 아홉은 채도가 낮다', () => {
    const vivid = all.filter((c) => {
      const [r, g, b] = c.map((v) => (v / 255) ** 2)
      return Math.max(r, g, b) - Math.min(r, g, b) > 0.08 && Math.max(r, g, b) > 0.1
    })
    expect(vivid.length).toBeLessThan(200)
  })
  it('절반 넘게 어둡다', () => expect(all.filter((c) => Math.max(...c) < 90).length).toBeGreaterThan(500))
  it('끝값에서도 색을 준다', () => expect(wearOf(1)).toHaveLength(3))
  it('같은 자리는 같은 난수', () => expect(rollAt(10, 20)).toBe(rollAt(10, 20)))
})
