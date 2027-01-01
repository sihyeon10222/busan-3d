import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { scriptPath } from '../../../../test/support/paired-scripts'
import { ROOM_CUTS, SHOP_MARK, roomKind, wallLayers } from './room-kinds'

describe('가게 안의 실내', () => {
  it('난수를 업종의 몫대로 나눈다', () => {
    expect(roomKind(0)).toBe(0)
    expect(roomKind(0.4)).toBe(3)
    expect(roomKind(1)).toBe(ROOM_CUTS.length - 1)
    for (let i = 1; i < ROOM_CUTS.length; i++) expect(ROOM_CUTS[i]).toBeGreaterThan(ROOM_CUTS[i - 1])
  })

  it('실내 층은 외벽 종류로 세지 않는다', () => {
    expect(wallLayers(196, { first: 176, layers: 20, wide: 3.2, tall: 2.4 })).toBe(176)
    expect(wallLayers(176)).toBe(176)
  })

  it('업종의 수가 생성기의 그림과 같다', () => {
    const file = scriptPath('tiles/shop_rooms.py')
    if (!existsSync(file)) return
    const kinds = /KINDS = \[([^\]]*)\]/.exec(readFileSync(file, 'utf8'))![1].split(',')
    expect(kinds).toHaveLength(ROOM_CUTS.length)
  })

  it('업종을 적는 표시가 생성기와 같다', () => {
    const file = scriptPath('tiles/shop_kinds.py')
    if (!existsSync(file)) return
    const [, low, high] = /LOW, HIGH = (\d), (\d)/.exec(readFileSync(file, 'utf8'))!
    expect([Number(low), Number(high)]).toEqual([SHOP_MARK.low, SHOP_MARK.high])
  })
})
