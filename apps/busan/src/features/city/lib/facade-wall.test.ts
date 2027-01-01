import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { scriptPath } from '../../../../test/support/paired-scripts'
import { WALL, WALL_CUTS, wallKindNumber } from './facade-wall'

describe('벽 마감 고르기', () => {
  it('외벽 종류마다 한 줄, 종류 없는 벽의 줄이 끝에 하나 있다', () => {
    const kinds = readFileSync(scriptPath('tiles/kinds.py'), 'utf8')
    // 종류는 뒤에서 덧붙인다(FAMILIES += [...])
    const families = [...kinds.matchAll(/^FAMILIES \+?= \[([^\]]+)\]/gm)].flatMap((m) => m[1].split(',')).length
    expect(WALL_CUTS.length).toBe(families + 1)
  })

  it('자르는 자리는 늘어나는 차례이고 1을 넘지 않는다', () => {
    for (const [a, b, c] of WALL_CUTS) {
      expect(a).toBeLessThanOrEqual(b)
      expect(b).toBeLessThanOrEqual(c)
      expect(c).toBeLessThanOrEqual(1)
    }
  })

  it('붉은 벽은 벽돌, 그 밖은 건물 난수가 판·타일·드라이비트·페인트 차례로 가른다', () => {
    const villa = WALL_CUTS[7]
    expect(wallKindNumber(villa, 0.3, true)).toBe(WALL.brick)
    expect(wallKindNumber(villa, 0.05, false)).toBe(WALL.panel)
    expect(wallKindNumber(villa, 0.3, false)).toBe(WALL.tile)
    expect(wallKindNumber(villa, 0.7, false)).toBe(WALL.dryvit)
    expect(wallKindNumber(villa, 0.9, false)).toBe(WALL.paint)
  })
})
