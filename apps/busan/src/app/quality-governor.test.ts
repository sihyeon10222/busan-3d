import { describe, expect, it } from 'vitest'
import { QualityGovernor } from './quality-governor'

/** 단계마다 정해진 프레임 시간이 나오는 기계를 seconds초 돌리고, 바뀐 기록을 돌려준다. */
const run = (g: QualityGovernor, cost: (level: number, t: number) => number, seconds: number) => {
  const changes: { t: number; level: number }[] = []
  let now = 0
  while (now < seconds * 1000) {
    const ms = Math.max(16.7, cost(g.level, now / 1000))
    now += ms
    if (g.sample(ms, now)) changes.push({ t: now / 1000, level: g.level })
  }
  return changes
}

describe('화질 자동 조절', () => {
  it('빠른 기계에서는 가장 좋은 단계로 올라가 머문다', () => {
    const g = new QualityGovernor(5, 2)
    const c = run(g, () => 9, 120)
    expect(g.level).toBe(0)
    expect(c).toHaveLength(2)
  })

  it('느린 기계에서는 초당 30장이 나오는 단계까지만 내려간다', () => {
    const g = new QualityGovernor(5, 0)
    run(g, (l) => [60, 45, 30, 19, 12][l], 60)
    expect(g.level).toBe(2)
  })

  it('한 단계 차이로 빠름과 느림이 갈려도 오르내림을 되풀이하지 않는다', () => {
    const g = new QualityGovernor(5, 1)
    // 1단계는 60장, 0단계는 20장: 올리면 반드시 다시 내려온다
    const c = run(g, (l) => (l === 0 ? 50 : 10), 1200)
    // 20분 동안 시도는 처음, 1분 뒤, 5분 뒤, 21분 뒤뿐이라 많아야 세 번 오르내린다
    expect(c.length).toBeLessThanOrEqual(6)
    expect(g.level).toBe(1)
    const last = c.at(-1)!.t
    expect(last).toBeLessThan(420)
  })

  it('초당 30장으로 도는 동안에는 아무것도 바꾸지 않는다', () => {
    const g = new QualityGovernor(5, 2)
    expect(run(g, () => 33.3, 300)).toHaveLength(0)
    expect(g.locked).toBe(false)
  })

  it('내려도 나아지지 않으면(초당 20장으로 묶인 화면) 되돌리고 그만둔다', () => {
    const g = new QualityGovernor(5, 1)
    run(g, () => 50, 60)
    expect(g.level).toBe(1)
    expect(g.locked).toBe(true)
  })

  it('기기가 뜨거워져 천천히 느려지면 한 칸씩 사이를 두고 내려간다', () => {
    const g = new QualityGovernor(4, 0)
    // 10분에 걸쳐 같은 화질의 프레임 시간이 두 배가 된다
    const c = run(g, (l, t) => [28, 22, 17, 12][l] * (1 + Math.min(1, t / 600)), 900)
    expect(c.every((q, i) => !i || q.t - c[i - 1].t > 8)).toBe(true)
    expect(g.level).toBe(2)
    expect(c.length).toBeLessThanOrEqual(6)
  })

  it('내려도 나아지지 않는 일이 되풀이되면 높은 화질로 되돌리지 않고 내려간 채로 둔다', () => {
    const g = new QualityGovernor(4, 0)
    run(g, () => 55, 300)
    expect(g.level).toBeGreaterThanOrEqual(2)
  })

  it('쉬는 동안과 잠깐의 멈춤에는 반응하지 않는다', () => {
    const g = new QualityGovernor(5, 1)
    let now = 0
    g.rest(0, 5000)
    for (; now < 5000; now += 80) expect(g.sample(80, now)).toBe(false)
    // 60장으로 도는 사이에 끼는 0.3초 멈춤
    const c = run(g, (_, t) => (Math.floor(t * 60) % 40 === 0 ? 300 : 16.7), 5)
    expect(c).toHaveLength(0)
  })
})
