import { describe, expect, it } from 'vitest'
import { LAMPS_AT, LAMP_FROM, dimmed, packNits } from './lamp-exposure'

describe('dimmed', () => {
  it('17:30과 한낮(night 0)에는 어떤 노출에서도 손대지 않는다', () => {
    for (const exposure of [1, 8, 33, 700]) expect(dimmed(LAMPS_AT.room, exposure, 0)).toBe(1)
  })

  it('밤과 해질녘에는 노출을 곱한 밝기가 장소와 상관없이 같다', () => {
    for (const night of [0.75, 1]) for (const exposure of [128, 418, 680]) expect(dimmed(LAMPS_AT.sign, exposure, night) * exposure).toBeCloseTo(LAMPS_AT.sign)
  })

  it('노출이 덜 열린 곳을 더 밝히지는 않는다', () => {
    expect(dimmed(LAMPS_AT.room, 4, 1)).toBe(1)
  })

  it('가게 벽(400nit 아래)과 전구(700nit 위)가 경계의 양쪽에 놓인다', () => {
    expect(packNits(390)).toBeLessThan(packNits(LAMP_FROM[0]))
    expect(packNits(LAMP_FROM[1])).toBeLessThan(1)
    expect(2 ** (packNits(160) * 14) - 1).toBeCloseTo(160)
  })
})
