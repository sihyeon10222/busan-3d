import { describe, expect, it, vi } from 'vitest'

// 자료를 푸는 일꾼(Worker)은 시험 환경에 없다
vi.mock('../../../shared/lib/loader', () => ({ loadBin: vi.fn() }))
const { spotLods } = await import('./spots')

describe('spotLods', () => {
  it('0은 끝까지로 바꾸고 살림만 기기 배율을 곱한다', () => {
    expect(spotLods([400, 0], false, 0.5, false)).toEqual([
      [0, 400],
      [1, 1e6],
    ])
    expect(spotLods([60, 400], true, 0.5, false)).toEqual([
      [0, 30],
      [1, 200],
    ])
  })

  it('낮은 기기에서는 가장 고운 형상을 빼되 하나뿐이면 남긴다', () => {
    expect(spotLods([400, 0], false, 1, true)).toEqual([[1, 1e6]])
    expect(spotLods([900], false, 1, true)).toEqual([[0, 900]])
  })
})
