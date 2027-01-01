import { describe, expect, it } from 'vitest'
import { fetchWithin, mayEnter, mustLeave, reach, type Gate } from './gate'

const box = [-100, -100, 100, 100] as const

describe('reach', () => {
  it('영역 안의 낮은 자리는 0이다', () => {
    expect(reach(box, { x: 0, y: 10, z: 0 })).toBe(0)
    expect(reach(box, { x: 99, y: 40, z: 99 }, 3)).toBe(0)
  })

  it('three의 z는 북의 반대다', () => {
    expect(reach(box, { x: 0, y: 0, z: 150 })).toBe(50)
    expect(reach(box, { x: 0, y: 0, z: -130 })).toBe(30)
    expect(reach(box, { x: 140, y: 0, z: 130 })).toBe(50)
  })

  it('높이는 40m 위부터 rise배로 친다', () => {
    expect(reach(box, { x: 0, y: 110, z: 0 }, 3)).toBe(210)
    expect(reach(box, { x: 0, y: 110, z: 0 })).toBe(70)
  })
})

describe('구역을 켜고 끄는 자리', () => {
  const plain: Gate = { enter: 420, leave: 1.3 }
  const capped: Gate = { enter: 210, leave: 1.3, ceiling: 60 }

  it('한도가 없으면 거리만 본다', () => {
    expect(mayEnter(plain, 419, 170)).toBe(true)
    expect(mayEnter(plain, 421, 2)).toBe(false)
    expect(mustLeave(plain, 500, 170)).toBe(false)
    expect(mustLeave(plain, 547, 2)).toBe(true)
  })

  it('한도 위에서는 가까워도 켜지 않는다', () => {
    expect(mayEnter(capped, 0, 59)).toBe(true)
    expect(mayEnter(capped, 0, 61)).toBe(false)
    expect(mayEnter(capped, 200, 30)).toBe(true)
  })

  it('한도를 조금 넘은 높이에서는 켜진 것을 그대로 둔다', () => {
    expect(mustLeave(capped, 0, 70)).toBe(false)
    expect(mustLeave(capped, 0, 76)).toBe(true)
    expect(mustLeave(capped, 274, 10)).toBe(true)
  })

  it('투어 중에는 더 가까이 와야 켠다', () => {
    expect(mayEnter(capped, 180, 10, 150)).toBe(false)
    expect(mayEnter(capped, 140, 10, 150)).toBe(true)
  })
})

describe('fetchWithin', () => {
  it('어느 기기에서도 버리는 거리 안에서만 받기 시작한다', () => {
    for (const forget of [450, 700, 900, 1500, 3000]) expect(fetchWithin(900, forget)).toBeLessThan(forget)
    expect(fetchWithin(900, 3000)).toBe(900)
  })
})
