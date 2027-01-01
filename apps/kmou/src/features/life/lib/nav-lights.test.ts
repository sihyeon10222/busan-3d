import { describe, expect, it } from 'vitest'
import { bearing, lightsOf, visible } from './nav-lights'

/** 보는 이의 자리(배에서 본 x 동, z 남)에서 보이는 등의 색들 */
const seen = (kind: string, yaw: number, x: number, z: number) =>
  lightsOf(kind, false)
    .filter((l) => visible(l, bearing(yaw, x, z)))
    .map((l) => l.color)
    .sort()

describe('배의 항해등', () => {
  it('우현에서는 초록, 좌현에서는 빨강이 보인다', () => {
    // 동쪽(+x)으로 가는 배: 오른쪽은 남쪽(+z)이다
    expect(seen('tug', 0, 10, 300)).toEqual(['green', 'white'])
    expect(seen('tug', 0, 10, -300)).toEqual(['red', 'white'])
    // 북쪽(-z)으로 가는 배: 오른쪽은 동쪽이다
    expect(seen('tug', Math.PI / 2, 300, -10)).toEqual(['green', 'white'])
  })

  it('뒤에서는 선미의 흰 등만 보인다', () => {
    expect(seen('fishing_boat', 0, -300, 5)).toEqual(['white'])
    expect(seen('fishing_boat', 0, -300, -5)).toEqual(['white'])
  })

  it('큰 배는 앞에서 흰 등 둘이 보이고, 닻을 내리면 사방에서 흰 등만 보인다', () => {
    expect(seen('container_ship', 0, 300, 5)).toEqual(['green', 'white', 'white'])
    for (const [x, z] of [
      [300, 0],
      [-300, 0],
      [0, 300],
      [0, -300],
    ])
      expect(lightsOf('container_ship', true).filter((l) => visible(l, bearing(0.5, x, z)))).toHaveLength(2)
  })
})
