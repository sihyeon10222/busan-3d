import { describe, expect, it } from 'vitest'
import { ARRIVAL, hoverRate, shouldWait } from './arrival'

/** 준비가 ready초에 끝나는 이동. 닿을 때까지의 시간과 기다린 동안 가장 멀리 간 몫 */
const fly = (zoneAt: number, streetAt: number, seconds = 3) => {
  let [progress, now, waited, most] = [0, 0, 0, 0]
  const dt = 1 / 60
  while (progress < 1 && now < 60) {
    const wait = shouldWait({ progress, waited, zone: now < zoneAt, bare: now < streetAt })
    if (wait) {
      waited += dt
      most = progress
    }
    progress += ((wait ? hoverRate(progress, seconds) : 1) * dt) / seconds
    now += dt
  }
  return { now, most }
}

describe('도착을 기다리기', () => {
  it('준비된 곳에는 제때 닿는다', () => expect(fly(0, 0).now).toBeCloseTo(3, 1))
  it('구역이 켜지면 곧 닿는다', () => {
    const f = fly(8, 2)
    expect(f.now).toBeGreaterThan(8)
    expect(f.now).toBeLessThan(9.5)
  })
  it('기다리는 동안 내려앉지 않는다', () => expect(fly(1e9, 1e9).most).toBeLessThan(ARRIVAL.to))
  it('구역이 너무 늦으면 길이 있는 타일로 내려선다', () => {
    const f = fly(1e9, 5)
    expect(f.now).toBeGreaterThan(ARRIVAL.zone)
    expect(f.now).toBeLessThan(ARRIVAL.zone + 3)
  })
  it('아무것도 오지 않아도 끝내 닿는다', () => expect(fly(1e9, 1e9).now).toBeLessThan(ARRIVAL.street + 3))
})
