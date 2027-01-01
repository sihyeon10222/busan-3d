import { describe, expect, it } from 'vitest'
import { FADE, LEVELS, crowds, fadeToward, hides, pickLevels, shown, touches } from './vehicle-levels'

describe('차의 단계', () => {
  it('어느 거리에서나 두 단계의 몫을 더하면 전체가 된다', () => {
    const out = [0, 0, 0, 0]
    for (let d = 0; d < 600; d += 0.5) {
      const n = pickLevels(d, out)
      if (n === 1) expect(out[1]).toBe(1)
      else {
        expect(out[2]).toBe(out[0] + 1)
        expect(out[1] - out[3]).toBeCloseTo(out[1] * 2)
        expect(out[1]).toBeGreaterThan(0)
        expect(out[1]).toBeLessThan(1)
      }
    }
    expect(pickLevels(LEVELS[0].until - LEVELS[0].blend - 0.1, out)).toBe(1)
    expect(out[0]).toBe(0)
  })

  it('바뀌는 거리에 선 차도 어느 한 단계는 뚜렷이 그린다', () => {
    const out = [0, 0, 0, 0]
    for (const { until } of LEVELS)
      for (const d of [until - 0.05, until - 1e-4, until]) {
        const n = pickLevels(d, out)
        // 셰이더는 0.004보다 작은 몫을 접어 없앤다
        for (let i = 0; i < n; i++) expect(Math.abs(out[i * 2 + 1])).toBeGreaterThanOrEqual(0.02)
      }
  })
})

describe('카메라 코앞의 차', () => {
  const car = { half: 2.45, wide: 0.93, facing: 1 }
  const bus = { half: 5.5, wide: 1.25, facing: 1 }

  it('멈춘 화면에서는 앞을 막는 버스를 감추고 옆과 뒤의 차는 둔다', () => {
    expect(crowds({ ...bus, ahead: 0, side: 6 })).toBe(true)
    expect(crowds({ ...bus, ahead: 0, side: 6, facing: -0.5 })).toBe(false)
    expect(crowds({ ...bus, ahead: 24, side: 3 })).toBe(false)
    expect(crowds({ ...car, ahead: 0, side: 4 })).toBe(true)
    // 세워 둔 차는 골목의 모습이므로 코앞에 있을 때만
    expect(crowds({ ...car, ahead: 0, side: 4 }, true)).toBe(false)
    expect(crowds({ ...car, ahead: 0, side: 2.5 }, true)).toBe(true)
  })

  it('차로에 선 카메라로 다가오면 닿기 한참 전에 감춘다', () => {
    expect(hides({ ...car, ahead: 12, side: 0 }, false)).toBe(false)
    expect(hides({ ...car, ahead: 7.5, side: 0.3 }, false)).toBe(true)
    // 큰 차는 더 멀리서부터 비킨다
    expect(hides({ ...bus, ahead: 14, side: 0 }, false)).toBe(true)
  })

  it('보도 옆을 지나가는 차는 그대로 보인다', () => {
    expect(hides({ ...car, ahead: 0, side: 3 }, false)).toBe(false)
    expect(hides({ ...bus, ahead: 0, side: 4 }, false)).toBe(false)
  })

  it('차체가 카메라에 닿으면 어느 쪽에서든 감춘다', () => {
    expect(hides({ ...car, ahead: 0, side: 1, facing: -1 }, false)).toBe(true)
    expect(touches({ ...car, ahead: 2.6, side: 0 }, 0.35)).toBe(true)
    expect(touches({ ...car, ahead: 0, side: 1.6 }, 0.35)).toBe(false)
  })

  it('문턱에 걸친 차가 켜졌다 꺼졌다 하지 않는다', () => {
    let hidden = false
    let flips = 0
    for (let k = 0; k < 200; k++) {
      const next = hides({ ...car, ahead: 9.05 + Math.sin(k) * 0.3, side: 0 }, hidden)
      if (next !== hidden) flips++
      hidden = next
    }
    expect(flips).toBeLessThanOrEqual(1)
  })

  it('감추기는 자리와 상관없이 정해진 시간 안에 끝난다', () => {
    let v = 0
    for (let t = 0; t < FADE; t += 1 / 60) v = fadeToward(v, true, 1 / 60)
    expect(v).toBe(1)
    expect(shown(v)).toBe(0)
    expect(fadeToward(1, false, Infinity)).toBe(0)
    expect(shown(0)).toBe(1)
  })
})
