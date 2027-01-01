import { describe, expect, it } from 'vitest'
import { heightOn } from './height-on'

describe('heightOn', () => {
  const [a, b, c] = [
    [0, 0, 0],
    [4, 2, 0],
    [0, 0, 4],
  ]
  it('기울어진 면의 높이를 읽는다', () => expect(heightOn(a, b, c, 1, 1)).toBeCloseTo(0.5))
  it('밖이면 null', () => expect(heightOn(a, b, c, 3, 3)).toBeNull())
})
