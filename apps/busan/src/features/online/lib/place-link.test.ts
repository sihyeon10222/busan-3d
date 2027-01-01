import { describe, expect, it } from 'vitest'
import { linkTo, parsePlace } from './place-link'

const p = { x: 12.3, y: 4.2, z: -560, yaw: 1.25, pitch: -0.1, walking: true }

describe('자리 링크', () => {
  it('링크로 만들었다가 그대로 읽는다', () => {
    const link = linkTo(p, 'https://a.test/kmou/?quality=low#x')
    expect(link).toBe('https://a.test/kmou/?at=12.3,4.2,-560.0,1.25,-0.10,w')
    expect(parsePlace(link)).toEqual(p)
    expect(parsePlace(link.replaceAll(',', '%2C'))).toEqual(p)
  })
  it('좌표만 적어도 읽는다', () => {
    expect(parsePlace(' 10, 20 30 ')).toEqual({ x: 10, y: 20, z: 30, yaw: 0, pitch: 0, walking: false })
  })
  it('읽을 수 없거나 지도 밖이면 받지 않는다', () => {
    for (const s of ['', '1,2', 'a,b,c', '1,2,3,4,5,6', '99999,1,1', '1,99999,1', 'https://a.test/?at=%', 'Infinity,1,1']) expect(parsePlace(s)).toBeNull()
  })
})
