import { describe, expect, it } from 'vitest'
import { rowAngles, streetForm } from './street-form'

describe('streetForm', () => {
  const row = Array.from({ length: 400 }, (_, i) => streetForm('zelkova_a', 2000 + i * 7, -3000))
  const kept = row.filter((f) => f !== null)

  it('같은 자리는 늘 같은 모양이다', () => {
    expect(streetForm('plane_a', 120.5, 431.1)).toEqual(streetForm('plane_a', 120.5, 431.1))
  })

  it('열에 하나쯤 자리를 비운다', () => {
    const gone = 1 - kept.length / row.length
    expect(gone).toBeGreaterThan(0.03)
    expect(gone).toBeLessThan(0.15)
  })

  it('키가 들쭉날쭉하고 느티의 폭은 원형보다 좁다', () => {
    const tall = kept.map((f) => f.tall).sort((a, b) => a - b)
    expect(tall[Math.floor(tall.length * 0.95)] / tall[Math.floor(tall.length * 0.05)]).toBeGreaterThan(1.4)
    expect(kept.reduce((s, f) => s + f.wide / f.tall, 0) / kept.length).toBeLessThan(0.95)
  })

  it('자료에서 1.22배 키운 상자 밖의 나무를 되돌린다', () => {
    const mean = (x0: number) => {
      const v = Array.from({ length: 500 }, (_, i) => streetForm('holly_a', x0 + i * 3, -3000)).filter((f) => f !== null)
      return v.reduce((s, f) => s + f.tall, 0) / v.length
    }
    expect(mean(-6000) / mean(2000)).toBeGreaterThan(0.75)
    expect(mean(-6000) / mean(2000)).toBeLessThan(0.9)
  })
})

describe('rowAngles', () => {
  it('줄지어 선 나무는 줄의 방위를, 홀로 선 나무는 NaN을 낸다', () => {
    const a = rowAngles([0, 0, 7, 0, 14, 0, 500, 500])
    expect(Math.abs(Math.sin(a[0]))).toBeCloseTo(0, 5)
    expect(Math.abs(Math.sin(a[1]))).toBeCloseTo(0, 5)
    expect(a[3]).toBeNaN()
  })

  it('비스듬한 줄의 방위는 three의 세로축 회전을 따른다', () => {
    const [a] = rowAngles([0, 0, 6, -6])
    expect(a).toBeCloseTo(Math.PI / 4, 5)
  })
})
