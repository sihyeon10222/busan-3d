import { describe, expect, it } from 'vitest'
import { readStreetSwitch } from './street-switch'

const base = { props: 1, walkers: 1, wires: 2 }

describe('거리 살림의 스위치', () => {
  it('값이 없으면 기기 단계의 값을 그대로 쓴다', () => {
    expect(readStreetSwitch(null, base)).toEqual(base)
    expect(readStreetSwitch('', base)).toEqual(base)
  })

  it('plain은 물건과 사람을 끄고 전선을 굵은 줄만 남긴다', () => {
    expect(readStreetSwitch('plain', base)).toEqual({ props: 0, walkers: 0, wires: 1 })
  })

  it('항목마다 덮어쓴다', () => {
    expect(readStreetSwitch('walkers:0.25,wires:0', base)).toEqual({ props: 1, walkers: 0.25, wires: 0 })
  })

  it('범위를 벗어난 값은 묶고 모르는 항목은 버린다', () => {
    expect(readStreetSwitch('walkers:7,wires:9,props:-1,cats:3,props', base)).toEqual({ props: 0, walkers: 1, wires: 2 })
    expect(readStreetSwitch('walkers:many', base)).toEqual(base)
  })
})
