import { expect, test } from 'vitest'
import type { Room } from '../../../shared/lib/feature'
import { acousticsOf, impulse, measureDecay, roomClass } from './acoustics'
import { seeded } from './noise'

const RATE = 48000
/** 실제 평면에서 나오는 크기의 방들과, 그 방의 잔향 시간이 들어야 할 범위(초) */
const ROOMS: [string, Room, number, number][] = [
  ['체육관', { kind: 'court', area: 1375, height: 10.6 }, 1.8, 3.2],
  ['강당', { kind: 'auditorium', area: 1000, height: 9.6 }, 1.2, 2.4],
  ['계단실', { kind: 'stair', area: 21, height: 3.6 }, 0.9, 1.9],
  ['화장실', { kind: 'wc_m', area: 22, height: 2.7 }, 0.7, 1.4],
  ['복도', { kind: 'corridor', area: 80, height: 2.5 }, 0.5, 1.2],
  ['강의실', { kind: 'lecture', area: 55, height: 2.7 }, 0.3, 0.8],
  ['연구실', { kind: 'office', area: 23, height: 2.7 }, 0.25, 0.65],
  ['열람실', { kind: 'reading', area: 131, height: 3.5 }, 0.2, 0.6],
  ['버스', { kind: 'bus', area: 26, height: 2.2 }, 0.1, 0.4],
]

test.each(ROOMS)('%s의 울림을 만들어 재면 정한 잔향 시간이 나온다', (_, room, low, high) => {
  const a = acousticsOf(room)
  expect(a.rt60).toBeGreaterThan(low)
  expect(a.rt60).toBeLessThan(high)
  const sides = impulse(a, RATE, seeded(7))
  for (const d of sides) {
    const t = measureDecay(d, RATE)
    expect(t).toBeGreaterThan(a.rt60 * 0.7)
    expect(t).toBeLessThan(a.rt60 * 1.3)
    let power = 0
    for (const v of d) power += v * v
    expect(power).toBeCloseTo(1, 3)
    expect(Math.abs(d[d.length - 1])).toBeLessThan(1e-3)
  }
})

test('크고 단단한 방일수록 오래 울린다', () => {
  const [court, hall, , , corridor, , office, reading] = ROOMS.map((r) => acousticsOf(r[1]).rt60)
  expect(court).toBeGreaterThan(hall)
  expect(hall).toBeGreaterThan(corridor)
  expect(corridor).toBeGreaterThan(office)
  // 열람실은 연구실의 다섯 배 크기인데도 카펫과 책이 있어 더 울리지 않는다
  expect(reading).toBeLessThan(office * 1.1)
})

test('모르는 방은 보통 방으로 치고, 크기가 비슷한 방은 울림을 함께 쓴다', () => {
  expect(roomClass('무엇인지 모름')).toBe('plain')
  expect(acousticsOf({ kind: 'office', area: 23, height: 2.7 }).key).toBe(acousticsOf({ kind: 'office', area: 25, height: 2.7 }).key)
})
