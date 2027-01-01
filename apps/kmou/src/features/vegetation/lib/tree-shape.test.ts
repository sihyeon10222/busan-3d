import { expect, test } from 'vitest'
import { CARD_VERTS, branches, leafCards, swayOf, unfold } from './tree-shape'

const at = (a: ArrayLike<number>, i: number, n = 3) => Array.from({ length: n }, (_, k) => a[i * n + k])

test('팔면체에 접은 방향이 되돌아온다', () => {
  expect(unfold(0, 0)).toEqual([0, 1, 0])
  expect(unfold(1, 0)[0]).toBeCloseTo(1)
  // 아래를 보는 방향은 귀퉁이로 접힌다
  expect(unfold(1, 1)[1]).toBeCloseTo(-1)
})

test('카드는 제 크기로 서고 잎맥에서 접힌다', () => {
  // 위로 뻗고 남쪽(+z)을 보는 1m 카드
  const s = leafCards(new Int16Array([0, 2000, 0, 1000]), new Int8Array([0, 0, 0, 127]), new Uint8Array([5, 200, 10, 0]), 0, 1, 512)
  expect(s.pos.length).toBe(CARD_VERTS * 3)
  const [bl, bm, br, tl] = [0, 1, 2, 3].map((i) => at(s.pos, i))
  expect(tl[1] - bl[1]).toBeCloseTo(1)
  expect(br[0]).toBeGreaterThan(0.4)
  // 가운데(잎맥)가 양옆보다 앞으로 나온다
  expect(bm[2]).toBeGreaterThan(bl[2] + 0.1)
  // 다섯째 칸은 둘째 줄 둘째 칸이다. 그림의 0행이 위라 카드의 밑이 큰 v를 읽는다
  expect(s.uv[0]).toBeGreaterThan(0.25)
  expect(s.uv[4]).toBeLessThan(0.5)
  expect(s.uv[1]).toBeGreaterThan(s.uv[7])
})

const pole = { a: new Int16Array([0, 0, 0, 1500, 0, 3000, 0, 1000, 500, 4000, 0, 400]), b: new Uint8Array([1, 90, 0, 0, 0, 120, 0, 0, 0, 200, 0, 0]) }

test('밑동은 땅에 묻히고 뿌리 쪽으로 벌어진다', () => {
  const s = branches(pole.a, pole.b, 0, 3, () => 8)
  const ys = Array.from({ length: s.pos.length / 3 }, (_, i) => s.pos[i * 3 + 1])
  expect(Math.min(...ys)).toBeLessThan(-0.2)
  const width = (lo: number, hi: number) => Math.max(...ys.map((y, i) => (y >= lo && y <= hi ? Math.hypot(s.pos[i * 3], s.pos[i * 3 + 2]) : 0)))
  expect(width(-0.05, 0.05)).toBeGreaterThan(width(0.7, 0.9) * 1.25)
  expect(Math.max(...s.index)).toBeLessThan(s.pos.length / 3)
})

test('둘레가 한 바퀴 이어지고 면이 바깥을 본다', () => {
  const s = branches(pole.a, pole.b, 0, 3, () => 6)
  expect(at(s.pos, 0)).toEqual(at(s.pos, 6))
  const [a, b, c] = Array.from(s.index.slice(0, 3), (i) => at(s.pos, i))
  const e1 = b.map((v, k) => v - a[k])
  const e2 = c.map((v, k) => v - a[k])
  const n = [e1[1] * e2[2] - e1[2] * e2[1], 0, e1[0] * e2[1] - e1[1] * e2[0]]
  expect(n[0] * a[0] + n[2] * a[2]).toBeGreaterThan(0)
})

test('줄기는 흔들리지 않고 가지 끝이 흔들린다', () => {
  expect(swayOf(0, 1, 0)).toBe(0)
  expect(swayOf(3, 5, 0)).toBeGreaterThan(swayOf(1, 5, 0))
})
