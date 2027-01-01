import { expect, test } from 'vitest'
import { areaOf, createGroundSurface, roomFloor } from './footing'

/** 네모 하나를 삼각형 둘로 */
const quad = (x0: number, z0: number, x1: number, z1: number) => [x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1]
const ground = () => {
  const pos = new Float32Array([...quad(-40, -40, 0, 40), ...quad(0, -40, 40, 40), ...quad(-40, 38, 40, 39)])
  const mat = new Uint8Array(12 * 4)
  for (let i = 0; i < 12; i++) mat[i * 4] = [1, 2, 0][Math.floor(i / 4)]
  const idx = new Uint32Array([0, 4, 8].flatMap((b) => [b, b + 1, b + 2, b, b + 2, b + 3]))
  return createGroundSurface({ head: { sections: [], materials: ['brick_red', 'asphalt', 'lawn'] }, data: { s_pos: pos, s_mat: mat, s_idx: idx } }, 128)
}

test('지면의 재질을 자리로 읽는다', () => {
  const at = ground()
  expect(at(-20, 5)).toBe('asphalt')
  expect(at(20, 5)).toBe('grass')
  expect(at(-1.5, 0)).toBe('asphalt')
  expect(at(1.5, 0)).toBe('grass')
})

test('땅이 없거나 범위 밖이면 모른다고 답한다', () => {
  const at = ground()
  expect(at(60, 60)).toBeNull()
  expect(at(5000, 0)).toBeNull()
})

test('방 종류마다 바닥이 정해지고, 모르는 방은 비닐 바닥이다', () => {
  expect(roomFloor('reading')).toBe('carpet')
  expect(roomFloor('stair')).toBe('stairs')
  expect(roomFloor('corridor')).toBe('terrazzo')
  expect(roomFloor('corridor', true)).toBe('vinyl')
  expect(roomFloor('stair', true)).toBe('stairs')
  expect(roomFloor('lecture')).toBe('vinyl')
  // 층 파일이 바닥을 적었으면 그것이 먼저다. 계단은 언제나 계단 소리다
  expect(roomFloor('office', false, 'carpet')).toBe('carpet')
  expect(roomFloor('stair', false, 'terrazzo')).toBe('stairs')
  expect(roomFloor('lounge', true, 'wood_floor')).toBe('vinyl')
})

test('다각형의 넓이는 도는 방향과 상관없다', () => {
  const p = [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
  ]
  expect(areaOf(p)).toBe(12)
  expect(areaOf([...p].reverse())).toBe(12)
})
