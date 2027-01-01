import { describe, expect, it } from 'vitest'
import { RopeLine } from './rope-line'

const line = new RopeLine({ pts: [0, 10, 0, 100, 10, 0, 100, 10, -100], gap: 60, first: 0, colors: [] })

describe('RopeLine', () => {
  it('간격이 길이를 고르게 나누도록 수를 정한다', () => {
    expect(line.length).toBeCloseTo(200)
    expect(line.count).toBe(3)
  })

  it('줄을 따라가며 진행 방향을 본다', () => {
    const q = [0, 0, 0, 0]
    line.place(0, 50, q)
    expect(q).toEqual([50, 10, 0, expect.closeTo(0)])
    line.place(0, 150, q)
    expect(q.map((v) => Math.round(v * 100) / 100)).toEqual([100, 10, -50, 1.57])
  })

  it('끝까지 가면 처음으로 돌아온다', () => {
    const a = [0, 0, 0, 0]
    const b = [0, 0, 0, 0]
    line.place(1, 30, a)
    line.place(1, 230, b)
    a.forEach((v, i) => expect(b[i]).toBeCloseTo(v))
  })
})
