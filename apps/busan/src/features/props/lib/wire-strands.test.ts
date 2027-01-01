import { describe, expect, it } from 'vitest'
import { STRAND, strandsOf, type Span } from './wire-strands'

const span = (over: Partial<Span> = {}): Span => ({ a: [0, 10, 0], b: [30, 11, 0], sag: 0.5, comm: 6, high: true, seed: 7, drop: false, ...over })

describe('전선 가닥', () => {
  it('높은 전주의 경간은 고압선 셋, 중성선, 저압선, 통신선 다발과 굵은 줄 하나로 펼친다', () => {
    const out: number[] = []
    expect(strandsOf(span(), 2, out)).toBe(3 + 1 + 1 + 6 + 1)
    expect(out.length).toBe(12 * STRAND)
  })

  it('같은 경간은 늘 같은 가닥을 낸다', () => {
    const a: number[] = []
    const b: number[] = []
    strandsOf(span(), 2, a)
    strandsOf(span(), 2, b)
    expect(a).toEqual(b)
  })

  it('통신선은 고압선보다 2m 넘게 낮고 더 처진다', () => {
    const out: number[] = []
    strandsOf(span(), 2, out)
    const high = out.slice(0, STRAND)
    const comm = out.slice(5 * STRAND, 6 * STRAND)
    expect(high[1] - comm[1]).toBeGreaterThan(2.2)
    expect(comm[7]).toBeGreaterThan(high[7])
  })

  it('가닥은 경간에 수직으로만 벌어진다', () => {
    const out: number[] = []
    strandsOf(span({ b: [0, 10, -30] }), 2, out)
    // 북쪽으로 뻗은 경간이면 남북 좌표는 그대로다
    for (let i = 0; i < out.length; i += STRAND) expect(out[i + 2]).toBeCloseTo(0, 6)
  })

  it('낮은 단계는 굵은 줄만 남기고 인입선을 그리지 않는다', () => {
    const out: number[] = []
    expect(strandsOf(span(), 1, out)).toBe(5)
    expect(strandsOf(span({ drop: true }), 1, out)).toBe(0)
    expect(strandsOf(span({ drop: true }), 2, [])).toBeGreaterThan(0)
  })
})
