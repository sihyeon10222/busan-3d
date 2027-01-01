import { expect, test } from 'vitest'
import { boardRows, BOARD, kindsLine } from './directory-board'
import { packCells, SIGN_SIZE, signCells } from './sign-atlas'

test('칸은 겹치지 않고, 넘치면 null을 준다', () => {
  const cells = [
    { w: 60, h: 40 },
    { w: 50, h: 20 },
    { w: 30, h: 60 },
  ]
  const at = packCells(cells, 128, 4)!
  for (let i = 0; i < 3; i++)
    for (let j = i + 1; j < 3; j++) {
      const apart = at[i].x + cells[i].w < at[j].x || at[j].x + cells[j].w < at[i].x || at[i].y + cells[i].h < at[j].y || at[j].y + cells[j].h < at[i].y
      expect(apart).toBe(true)
    }
  expect(packCells([{ w: 200, h: 10 }], 128, 4)).toBe(null)
})

test('표지의 칸이 그림판 한 장에 다 들어간다', () => {
  expect(packCells(signCells(), SIGN_SIZE)).not.toBe(null)
})

test('안내판은 위층이 위에 오고 판 밖으로 나가지 않는다', () => {
  const rows = boardRows(11)
  expect(rows[0].y).toBeGreaterThan(rows[10].y)
  expect(rows[10].y).toBe(BOARD.head)
  expect(rows[0].y + rows[0].h).toBeLessThanOrEqual(BOARD.h - BOARD.foot + 1e-6)
  expect(
    kindsLine([
      ['창고', 1],
      ['강의실', 4],
    ]),
  ).toBe('강의실 4 · 창고')
})
