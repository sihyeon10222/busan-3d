import { afterEach, describe, expect, it } from 'vitest'
import { device, setDevice } from './device'
import { spotsLevel } from './spots-level'

const at = (q: string) => spotsLevel(new URLSearchParams(q))
const { tier, street } = device
afterEach(() => setDevice({ tier, street }))

describe('spotsLevel', () => {
  it('0단계는 모두, 낮은 단계는 구조물만 그린다', () => {
    expect(at('')).toBe(2)
    setDevice({ tier: 2 })
    expect(at('')).toBe(1)
    setDevice({ street: { ...street, spots: 0 } })
    expect(at('')).toBe(0)
  })

  it('주소의 값이 먼저다', () => {
    expect(at('nospots')).toBe(0)
    expect(at('spots=1')).toBe(1)
    expect(at('spots=7')).toBe(2)
  })
})
