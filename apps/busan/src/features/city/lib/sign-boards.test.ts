import { describe, expect, it } from 'vitest'
import type { Container } from '../../../shared/lib/container'
import { foldLoneNames, isBoard } from './sign-boards'
import { SIGN } from './sign-record'

describe('isBoard', () => {
  it('입간판의 크기와 종류가 모두 맞을 때만 이름 면으로 본다', () => {
    expect(isBoard(530, 865, SIGN.blade | 4096)).toBe(true)
    expect(isBoard(560, 1560, SIGN.blade | 4096)).toBe(true)
    expect(isBoard(530, 1560, SIGN.blade)).toBe(false)
    expect(isBoard(530, 865, SIGN.band)).toBe(false)
  })
})

describe('foldLoneNames', () => {
  /** 이름 면 둘과 돌출 간판 하나. 판은 첫 이름의 자리에만 있다(2cm 눈금) */
  const tile = () => {
    const quad = (x: number, wide: number, tall: number) => [0, 1, 2, 3].map((k) => ({ p: [x + (k % 2) * 20, 105, 1000], m: [7, wide, tall, SIGN.blade] }))
    const v = [...quad(1000, 530, 865), ...quad(5000, 530, 865), ...quad(5000, 800, 2000)]
    return {
      head: { sections: [], b_groups: [{ kind: 2, start: 0, count: 18 }] },
      data: {
        b_pos: Uint16Array.from(v.flatMap((q) => [...q.p, 0])),
        b_misc: Uint16Array.from(v.flatMap((q) => q.m)),
        b_idx: Uint32Array.from([0, 4, 8].flatMap((o) => [o, o + 1, o + 2, o, o + 2, o + 3])),
        p_pos: Uint16Array.from([1010, 100, 1005, (4 << 8) | 13]),
      },
    } as unknown as Container
  }

  it('판이 없는 이름만 접고 나머지 간판은 그대로 둔다', () => {
    const c = tile()
    expect(foldLoneNames(c)).toBe(1)
    const idx = [...(c.data.b_idx as Uint32Array)]
    expect(idx.slice(0, 6)).toEqual([0, 1, 2, 0, 2, 3])
    expect(idx.slice(6, 12)).toEqual([4, 4, 4, 4, 4, 4])
    expect(idx.slice(12)).toEqual([8, 9, 10, 8, 10, 11])
  })

  it('간판이 없는 타일은 그냥 지나간다', () => expect(foldLoneNames({ head: { sections: [] }, data: {} } as unknown as Container)).toBe(0))
})
