import { expect, test } from 'vitest'
import { airCutoff, gustAt, mixFor, swellAt, taper } from './mix'

const at = (over: Partial<Parameters<typeof mixFor>[0]> = {}) => mixFor({ shore: 10, height: 2, indoors: false, night: 0, gust: 0.5, room: null, ...over })

test('파도는 물가에서 크고 멀어지면 사라진다', () => {
  expect(at().sea).toBeGreaterThan(0.4)
  expect(at({ shore: 300 }).sea).toBe(0)
  expect(at({ shore: 120 }).sea).toBeLessThan(at({ shore: 20 }).sea)
})

test('높이 날면 바람이 커지고 파도는 멀어진다', () => {
  expect(at({ height: 300 }).wind).toBeGreaterThan(at().wind)
  expect(at({ height: 300 }).sea).toBeLessThan(at().sea)
})

test('실내에서는 바깥 소리가 작고 먹먹하며 공조 소리가 깔린다', () => {
  const inside = at({ indoors: true, room: 'office' })
  expect(inside.through).toBeLessThan(at().through * 0.2)
  expect(inside.muffle).toBeLessThan(1000)
  expect(inside.room).toBeGreaterThan(0)
  expect(at().room).toBe(0)
})

test('버스 안은 방보다 덜 막히고 공조 소리가 없다', () => {
  const bus = at({ room: 'bus' })
  const office = at({ indoors: true, room: 'office' })
  expect(bus.through).toBeGreaterThan(office.through)
  expect(bus.through).toBeLessThan(1)
  expect(bus.room).toBe(0)
})

test('풀벌레는 밤에만 운다', () => {
  expect(at({ night: 1 }).insects).toBeGreaterThan(0)
  expect(at({ night: 0 }).insects).toBe(0)
})

test('바람이 세지면 잎과 바람이 함께 커진다', () => {
  expect(at({ gust: 1 }).leaves).toBeGreaterThan(at({ gust: 0.2 }).leaves * 2)
  expect(at({ gust: 1 }).wind).toBeGreaterThan(at({ gust: 0.2 }).wind)
})

test('바람의 세기는 0과 1 사이에서 매끄럽게 오르내린다', () => {
  let low = 1
  let high = 0
  for (let t = 0; t < 600; t += 0.2) {
    const g = gustAt(t)
    low = Math.min(low, g)
    high = Math.max(high, g)
    expect(Math.abs(gustAt(t + 0.2) - g)).toBeLessThan(0.08)
  }
  expect(low).toBeLessThan(0.1)
  expect(low).toBeGreaterThanOrEqual(0)
  expect(high).toBeGreaterThan(0.9)
  expect(high).toBeLessThanOrEqual(1)
})

test('파도는 끊기지 않고 밀려왔다 빠진다', () => {
  const all = Array.from({ length: 600 }, (_, i) => swellAt(i / 5))
  expect(Math.min(...all)).toBeGreaterThanOrEqual(0.55)
  expect(Math.max(...all)).toBeLessThanOrEqual(1)
  expect(Math.max(...all) - Math.min(...all)).toBeGreaterThan(0.3)
})

test('모든 갈래의 크기는 어디서나 0과 1 사이다', () => {
  for (const shore of [0, 60, 1e3])
    for (const height of [0, 80, 3e3])
      for (const night of [0, 1])
        for (const gust of [0, 1])
          for (const room of [null, 'bus', 'court', 'lab']) {
            const { muffle, ...rest } = at({ shore, height, night, gust, room, indoors: room === 'court' || room === 'lab' })
            for (const v of Object.values(rest)) {
              expect(v).toBeGreaterThanOrEqual(0)
              expect(v).toBeLessThanOrEqual(1)
            }
            expect(muffle).toBeGreaterThan(300)
          }
})

test('손잡이의 끝은 그대로, 가운데는 귀에 맞게 줄인다', () => {
  expect(taper(0)).toBe(0)
  expect(taper(1)).toBe(1)
  expect(taper(0.5)).toBeCloseTo(0.25)
  expect(taper(4)).toBe(1)
})

test('멀수록 먹먹해지되 아주 멀어도 낮은 소리는 남는다', () => {
  expect(airCutoff(5)).toBeGreaterThan(15000)
  expect(airCutoff(300)).toBeLessThan(airCutoff(50))
  expect(airCutoff(1e5)).toBe(700)
})
