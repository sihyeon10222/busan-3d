import { describe, expect, it } from 'vitest'
import { onlyBeside } from './near-parts'

describe('가까운 칸의 묶음', () => {
  it('입체 글자의 앞면(plain)과 옆면(fine)은 거리 단계와 상관없이 함께 그린다', () => {
    expect(onlyBeside('zone-plain')).toBe(false)
    expect(onlyBeside('zone-fine')).toBe(false)
  })
  it('벽 얼룩은 바로 곁에서만 그린다', () => expect(onlyBeside('zone-decal')).toBe(true))
})
