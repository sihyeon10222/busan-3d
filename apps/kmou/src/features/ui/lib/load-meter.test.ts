import { describe, expect, it } from 'vitest'
import { LoadMeter } from './load-meter'

describe('불러오는 중 표시', () => {
  it('짧은 받기는 알리지 않고, 길어지면 몫을 보인다', () => {
    const m = new LoadMeter()
    expect(m.update(4, 0)).toBeNull()
    expect(m.update(4, 500)).toBeNull()
    expect(m.update(1, 800)).toEqual({ percent: 75, slow: false })
  })
  it('일이 늘어도 뒤로 가지 않고, 끝나기 전에는 100이 아니다', () => {
    const m = new LoadMeter()
    m.update(10, 0)
    expect(m.update(2, 1000)?.percent).toBe(80)
    expect(m.update(40, 1100)?.percent).toBe(80)
    m.update(1000, 1200)
    expect(m.update(1, 1300)?.percent).toBe(99)
  })
  it('잠깐 비어도 꺼지지 않고, 다 받으면 꺼진 뒤 처음부터 센다', () => {
    const m = new LoadMeter()
    m.update(2, 0)
    m.update(1, 1000)
    expect(m.update(0, 1300)).not.toBeNull()
    expect(m.update(0, 1700)).toBeNull()
    expect(m.update(5, 1800)).toBeNull()
    expect(m.update(5, 2600)?.percent).toBe(0)
  })
  it('오래 걸리면 느리다고 알린다', () => {
    const m = new LoadMeter()
    m.update(3, 0)
    expect(m.update(2, 13_000)?.slow).toBe(true)
  })
})
