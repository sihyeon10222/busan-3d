import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { scriptPath } from '../../../../test/support/paired-scripts'
import { CAGED, ENTRY, LOBBY, VARIANTS, entryNumber, lobbyVariant, variantNumber } from './facade-variant'

describe('외벽 변형 고르기', () => {
  it('보조 변형의 몫이 0이면 건물의 주 변형 하나만 쓴다', () => {
    for (const roll of [0, 0.3, 0.99]) expect(variantNumber({ share: 0, building: [0.6, 0.2], column: [roll, roll] })).toBe(2)
  })

  it('몫 안에 든 열만 보조 변형(4~7)을 쓰고, 어느 것인지는 건물이 정한다', () => {
    expect(variantNumber({ share: 0.2, building: [0.1, 0.8], column: [0.1, 0.5] })).toBe(7)
    expect(variantNumber({ share: 0.2, building: [0.1, 0.8], column: [0.5, 0.5] })).toBe(0)
  })

  it('몫이 1인 종류는 칸마다 여덟 가운데서 고른다', () => {
    const seen = new Set(Array.from({ length: 80 }, (_, i) => variantNumber({ share: 1, building: [0, 0], column: [0, i / 80] })))
    expect(seen.size).toBe(VARIANTS.perFamily)
  })

  it('주거 1층은 문이 서는 열에 문 변형만, 그 밖의 열에는 문이 아닌 변형만 놓는다', () => {
    for (let i = 0; i < 20; i++) {
      expect(ENTRY.doors).toContain(entryNumber({ door: true, building: i / 20, column: 0.5 }))
      expect(ENTRY.others).toContain(entryNumber({ door: false, building: 0.5, column: i / 20 }))
    }
  })

  it('그림을 그리는 쪽과 변형 수, 종류 수가 같다', () => {
    const atlas = readFileSync(scriptPath('tiles/make_atlas.py'), 'utf8')
    expect(atlas).toMatch(/N, SS, V = 256, 2, 8/)
    expect(atlas).toContain('entry의 0·1·4·7은 문')
  })

  it('살이 그려진 칸의 목록이 생성기와 같다', () => {
    const text = readFileSync(scriptPath('tiles/make_atlas.py'), 'utf8')
    for (const { fam, variants } of CAGED) {
      const name = fam === 18 ? 'home' : 'entry'
      const body = text.slice(text.indexOf(`elif f == "${name}"`)).split(/\n {4}elif f == /)[1 - 1]
      const lines = body.split('\n').slice(1, 40)
      const end = lines.findIndex((l) => /^ {4}elif/.test(l))
      const own = lines.slice(0, end < 0 ? undefined : end)
      const caged = own.flatMap((l) => (l.includes('c.bars(') ? [/v == (\d)/.exec(l)?.[1] ?? '7'] : [])).map(Number)
      expect(caged).toEqual([...variants])
    }
  })
})

describe('빈 1층의 변형', () => {
  it('셔터(5)와 문(0, 1, 3)이 섞이고 여덟 안에 든다', () => {
    const got = Array.from({ length: 200 }, (_, i) => lobbyVariant(i / 200))
    expect(Math.max(...got)).toBeLessThan(VARIANTS.perFamily)
    const share = (v: number[]) => got.filter((g) => v.includes(g)).length / got.length
    expect(share([5])).toBeCloseTo(0.2, 1)
    expect(share([0, 1, 3, 7])).toBeGreaterThan(0.4)
    // 한 칸 전체가 통유리인 접이문(2)은 쓰지 않는다
    expect(LOBBY.variants.includes(2 as never)).toBe(false)
  })
})
