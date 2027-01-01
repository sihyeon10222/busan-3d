import { expect, test } from 'vitest'
import { pickTarget, scoreOf, type Target } from './target'

const eye = { x: 0, y: 1.7, z: 0 }
const ahead = { x: 1, y: 0, z: 0 }
const at = (x: number, z: number, extra: Partial<Target> = {}): Target => ({ x, y: 1.7, z, reach: 2, facing: 0.5, ...extra })

test('멀거나 시야에서 벗어난 것은 고르지 않는다', () => {
  expect(scoreOf(at(3, 0), eye, ahead)).toBe(null)
  expect(scoreOf(at(-1, 0), eye, ahead)).toBe(null)
  expect(scoreOf(at(1, 0, { y: 5 }), eye, ahead)).toBe(null)
})

test('마주 보는 것이 곁에 있는 의자를 이긴다', () => {
  const chair = at(-0.6, 0, { facing: -1, reach: 0.75 })
  const board = at(0.9, 0)
  expect(pickTarget([chair, board], eye, ahead)).toBe(board)
  // 고개를 돌리면 의자가 남는다
  expect(pickTarget([chair, board], eye, { x: -1, y: 0, z: 0 })).toBe(chair)
})

test('같은 쪽이면 가까운 것이 이긴다', () => {
  const near = at(0.8, 0.1)
  const far = at(1.6, 0)
  expect(pickTarget([far, near], eye, ahead)).toBe(near)
})

test('긴 것은 끝에 서서 마주 봐도 고른다', () => {
  const board = at(1.2, 3, { along: [0, 1], half: 3.2 })
  expect(scoreOf(board, eye, ahead)).not.toBe(null)
  expect(scoreOf(at(1.2, 3), eye, ahead)).toBe(null)
})

test('지금 할 일이 없는 것은 건너뛴다', () => {
  const near = at(0.8, 0)
  const far = at(1.6, 0)
  expect(pickTarget([near, far], eye, ahead, (t) => t !== near)).toBe(far)
})

test('승강기에서 내린 자리에서 옆의 안내판을 보면 안내판이, 등지고만 있으면 승강기가 뽑힌다', () => {
  const lift = at(-0.73, 0, { along: [0, 1], half: 0.4, reach: 2.6, facing: -1 })
  const board = at(-0.7, 1.35, { facing: 0.75 })
  const d = Math.hypot(0.7, 1.35)
  expect(pickTarget([lift, board], eye, { x: -0.7 / d, y: 0, z: 1.35 / d })).toBe(board)
  expect(pickTarget([lift, board], eye, ahead)).toBe(lift)
  expect(pickTarget([lift, board], eye, { x: -1, y: 0, z: 0 })).toBe(lift)
})
