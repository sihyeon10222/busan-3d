import { describe, expect, it } from 'vitest'
import { MAX_TILT, clampTilt, parkable, parkedTilt } from './tilt'

const deg = (v: number) => (v * Math.PI) / 180

describe('차의 기울기', () => {
  it('완만한 비탈은 그대로 두고 12도를 넘으면 자른다', () => {
    expect(clampTilt(deg(8))).toBeCloseTo(deg(8))
    expect(clampTilt(deg(17))).toBe(MAX_TILT)
    expect(clampTilt(deg(-40))).toBe(-MAX_TILT)
  })

  it('20도를 넘는 자리에는 세워 두지 않는다', () => {
    expect(parkable(deg(-19))).toBe(true)
    expect(parkable(deg(21))).toBe(false)
  })

  it('자료의 음수(y축 회전)는 앞이 들린 것이다', () => {
    const packed = (ry: number) => Math.round(((ry + 90) / 180) * 65535)
    expect(parkedTilt(packed(-10))).toBeCloseTo(deg(10), 3)
    expect(parkedTilt(packed(10))).toBeCloseTo(deg(-10), 3)
  })
})
