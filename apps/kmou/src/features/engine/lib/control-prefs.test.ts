import { describe, expect, it } from 'vitest'
import { CONTROL_DEFAULTS, parseControls } from './control-prefs'

describe('조작 설정 읽기', () => {
  it('없거나 깨졌으면 기본값이다', () => {
    expect(parseControls(null)).toEqual(CONTROL_DEFAULTS)
    expect(parseControls('{')).toEqual(CONTROL_DEFAULTS)
  })
  it('벗어난 값은 끝으로 자르고 모르는 값은 버린다', () => {
    const p = parseControls(JSON.stringify({ look: 'x', walk: 999, sprint: 0, fly: 'a', invert: true }))
    expect(p).toEqual({ ...CONTROL_DEFAULTS, walk: 15, sprint: 1.5, invert: true })
  })
})
