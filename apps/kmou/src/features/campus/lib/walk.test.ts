import { expect, test } from 'vitest'
import { floorAt, hidden, inside, pushOut, rayPrism, slide, type LevelNav, overGround, standBack } from './walk'

const square = (x0: number, z0: number, x1: number, z1: number) => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
]
const level = (y: number, extra: Partial<LevelNav> = {}): LevelNav => ({
  y,
  h: 4,
  walls: new Float32Array(),
  floors: [{ poly: square(0, 0, 10, 10), y }],
  ramps: [],
  ...extra,
})

test('다각형 안팎을 가린다', () => {
  expect(inside(square(0, 0, 10, 10), 5, 5)).toBe(true)
  expect(inside(square(0, 0, 10, 10), 11, 5)).toBe(false)
})

test('발 아래에서 가장 높은 바닥에 선다', () => {
  const levels = [level(0), level(4), level(8)]
  expect(floorAt(levels, 5, 5, 0)).toBe(0)
  expect(floorAt(levels, 5, 5, 4.2)).toBe(4)
  // 위층 바닥은 한 턱보다 높아 올라서지 못한다
  expect(floorAt(levels, 5, 5, 3)).toBe(0)
  expect(floorAt(levels, 20, 5, 4)).toBe(null)
})

test('계단의 비탈을 따라 오른다', () => {
  const stair = level(0, { floors: [], ramps: [{ poly: square(0, 0, 2, 4), a: [0, 0], b: [0, 4], y0: 0, y1: 2 }] })
  expect(floorAt([stair], 1, 0.2, 0)).toBeCloseTo(0.1)
  expect(floorAt([stair], 1, 1, 0.1)).toBeCloseTo(0.5)
  // 한 걸음에 반 층을 뛰어오르지는 못한다
  expect(floorAt([stair], 1, 3.5, 0)).toBe(null)
})

test('벽을 뚫지 못하고 벽을 따라 미끄러진다', () => {
  const walls = new Float32Array([0, 0, 10, 0])
  const [x, z] = pushOut(walls, 5, 0.1, 0.3)
  expect(x).toBeCloseTo(5)
  expect(z).toBeCloseTo(0.3)
  expect(pushOut(walls, 5, 1, 0.3)).toEqual([5, 1])
})

test('긴 걸음도 벽을 건너뛰지 못하고 벽을 따라 미끄러진다', () => {
  const walls = new Float32Array([0, 0, 10, 0])
  // 벽 너머 3m로 가려 해도 벽 앞에 선다. 옆으로 간 만큼은 간다
  const [x, z] = slide(walls, 5, 1, 6, -3, 0.3)
  expect(z).toBeCloseTo(0.3)
  expect(x).toBeGreaterThan(5.2)
  // 벽이 없는 쪽으로는 그대로 간다
  expect(slide(walls, 5, 1, 6, 2, 0.3)).toEqual([6, 2])
})

test('누른 자리의 시선이 건물의 벽이나 지붕에 닿는지 잰다', () => {
  const ring = square(0, 0, 10, 10)
  expect(rayPrism(ring, 0, 20, { x: -5, y: 5, z: 5 }, { x: 1, y: 0, z: 0 })).toBeCloseTo(5)
  expect(rayPrism(ring, 0, 20, { x: 5, y: 50, z: 5 }, { x: 0, y: -1, z: 0 })).toBeCloseTo(30)
  expect(rayPrism(ring, 0, 20, { x: -5, y: 25, z: 5 }, { x: 1, y: 0, z: 0 })).toBe(null)
  expect(rayPrism(ring, 0, 20, { x: -5, y: 5, z: 5 }, { x: -1, y: 0, z: 0 })).toBe(null)
})

test('벽 너머의 것은 가리고, 벽에 걸린 것은 보인다', () => {
  // 두께 0.15m의 벽: 복도 쪽 면 z = 2, 방 쪽 면 z = 2.15
  const walls = [0, 2, 10, 2, 0, 2.15, 10, 2.15]
  // 복도에서: 복도 쪽 면에 걸린 것은 보이고, 방 쪽 면에 걸린 것은 가린다
  expect(hidden(walls, 5, 1, 5, 1.98)).toBe(false)
  expect(hidden(walls, 5, 1, 5, 2)).toBe(false)
  expect(hidden(walls, 5, 1, 5, 2.16)).toBe(true)
  // 문으로 트인 자리로는 보인다
  expect(hidden([0, 2, 4, 2, 6, 2, 10, 2], 5, 1, 5, 4)).toBe(false)
})

const above = { x: 0, y: 40, z: 0 }
const east = { x: 1, y: 0, z: 0 }

test('산 너머의 건물은 보이지 않는다', () => {
  const hill = (x: number) => (x > 100 && x < 140 ? 60 : 5)
  expect(overGround(hill, above, east, 300)).toBe(false)
  expect(overGround(hill, above, east, 90)).toBe(true)
})

test('건물 바로 앞에서 터를 조금 덮는 땅은 가린 것이 아니다', () => {
  const bank = (x: number) => (x > 195 ? 60 : 5)
  expect(overGround(bank, above, east, 200)).toBe(true)
})

test('마주 서는 자리는 뒤의 벽에서 몸만큼 떨어진 데까지다', () => {
  // 판은 x = 0의 벽에 걸려 있고 앞(+x) 2m에 맞은편 벽이 있다
  const hall = [0, -5, 0, 5, 2, -5, 2, 5]
  expect(standBack(hall, 0, 0, 1, 0, 1.2, 0.3)[0]).toBeCloseTo(1.2)
  expect(standBack(hall, 0, 0, 1, 0, 3, 0.3)[0]).toBeCloseTo(1.7, 1)
})
