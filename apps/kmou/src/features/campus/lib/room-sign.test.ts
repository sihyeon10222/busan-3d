import { expect, test } from 'vitest'
import { roomNumbers, signSpots, type SignRoom } from './room-sign'

const box = (x0: number, z0: number, x1: number, z1: number) => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
]
const room = (id: number, kind: string, poly = box(0, 0, 1, 1)): SignRoom => ({ id, kind, name: kind, poly })

test('방 번호는 층과 차례로 짓고, 다니는 길과 화장실은 건너뛴다', () => {
  const n = roomNumbers([room(1, 'stair'), room(2, 'lecture'), room(3, 'wc_m'), room(5, 'office'), room(9, 'corridor')], 3)
  expect([...n]).toEqual([
    [2, '301'],
    [5, '302'],
  ])
})

test('표지는 문의 손잡이 쪽, 복도의 벽면에 붙고 복도 쪽을 본다', () => {
  // 복도 z 0~2, 방 z 2.15~8. 문은 x 3에서 4까지, 벽의 가운데 z 2.075
  const rooms = [room(1, 'lecture', box(0, 2.15, 10, 8)), room(2, 'corridor', box(0, 0, 10, 2))]
  const walls = [0, 2, 2.95, 2, 4.05, 2, 10, 2, 0, 2.15, 2.95, 2.15, 4.05, 2.15, 10, 2.15]
  const [s, ...rest] = signSpots(rooms, [{ p: [3, 5, 2.075], yaw: 0, w: 1, a: 1, b: 2 }], walls)
  expect(rest).toHaveLength(0)
  expect(s.x).toBeCloseTo(4.32)
  expect(s.z).toBeCloseTo(2)
  expect(s.room).toBe(1)
  expect(s.side).toBe(2)
  // 벽 속(+z)을 보는 각: +x를 (cos a, -sin a)로 돌린다
  expect(Math.cos(s.yaw)).toBeCloseTo(0)
  expect(-Math.sin(s.yaw)).toBeCloseTo(1)
})

test('손잡이 쪽 벽이 모자라면 경첩 쪽에 단다. 두 짝 문에는 하나만', () => {
  const rooms = [room(1, 'lecture', box(0, 2.15, 4.2, 8)), room(2, 'corridor', box(0, 0, 4.2, 2))]
  const walls = [0, 2, 2.95, 2, 4.05, 2, 4.2, 2]
  const doors = [
    { p: [3, 0, 2.075], yaw: 0, w: 0.5, a: 1, b: 2 },
    { p: [4, 0, 2.075], yaw: Math.PI, w: 0.5, a: 1, b: 2 },
  ]
  const got = signSpots(rooms, doors, walls)
  expect(got).toHaveLength(1)
  expect(got[0].x).toBeLessThan(3)
})
