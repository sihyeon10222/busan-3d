import { describe, expect, it } from 'vitest'
import { CYCLE, TrafficSim, isRed, type LaneData } from './traffic-sim'

const straight = (length: number, stops: number[] = []): LaneData => {
  const n = Math.round(length / 9) + 1
  const pts = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) pts[i * 3] = (i * length) / (n - 1)
  return { pts, speed: new Float32Array(n).fill(14), count: new Uint32Array([n]), gap: new Float32Array([35]), stops: new Float32Array(stops) }
}

/** 동쪽으로 가는 차로와, 가운데에서 그것을 가로지르는 남쪽 차로. 신호는 없고 남쪽 차로가 양보한다 */
const crossing = (): LaneData => {
  const n = 61
  const pts = new Float32Array(n * 6)
  for (let i = 0; i < n; i++) {
    pts[i * 3] = i * 10 - 300
    pts[(n + i) * 3 + 2] = i * 10 - 300
  }
  return {
    pts,
    speed: new Float32Array(n * 2).fill(12),
    count: new Uint32Array([n, n]),
    gap: new Float32Array([30, 45]),
    stops: new Float32Array(0),
    conflicts: new Float32Array([0, 297, 303, 1, 297, 303, 0, 1, 297, 303, 0, 297, 303, 1]),
  }
}
const kinds = [
  { length: 4.7, share: 0.8 },
  { length: 11, share: 0.2 },
]

const run = (sim: TrafficSim, seconds: number, each?: () => void) => {
  for (let t = 0, f = 0; t < seconds; t += 1 / 30, f++) {
    sim.step(1 / 30, () => 1, f)
    each?.()
  }
}

describe('차량 흐름', () => {
  it('차가 겹치지 않고 뒤로 가지 않는다', () => {
    const sim = new TrafficSim(straight(1200, [0, 600, 0, 0]), kinds)
    sim.setActive([0])
    const c = sim.active.get(0)!
    run(sim, 200, () => {
      for (let i = 1; i < c.n; i++) expect(c.s[i - 1] - kinds[c.kind[i - 1]].length - c.s[i]).toBeGreaterThan(0)
      for (let i = 0; i < c.n; i++) expect(c.v[i]).toBeGreaterThanOrEqual(0)
    })
    expect(c.n).toBeGreaterThan(8)
  })

  it('빨간불이면 정지선 앞에 서고 초록불이면 지나간다', () => {
    const sim = new TrafficSim(straight(900, [0, 500, 0, 1]), kinds)
    sim.setActive([0])
    const c = sim.active.get(0)!
    let queued = 0
    let passed = 0
    let before = new Map<number, number>()
    run(sim, CYCLE * 2, () => {
      const red = isRed(sim.time, 0, 1)
      const wait = Array.from({ length: c.n }, (_, i) => i).filter((i) => c.s[i] < 500 && c.s[i] > 380 && c.v[i] < 0.3).length
      if (red) queued = Math.max(queued, wait)
      const now = new Map<number, number>()
      for (let i = 0; i < c.n; i++) now.set(c.temper[i], c.s[i])
      for (const [k, s] of now) if (!red && (before.get(k) ?? 1e9) < 500 && s >= 500) passed++
      before = now
    })
    expect(queued).toBeGreaterThan(2)
    expect(passed).toBeGreaterThan(5)
  })

  it('두 축이 동시에 초록이 되지 않는다', () => {
    for (let t = 0; t < CYCLE; t += 0.25) expect(!isRed(t, 0, 0) && !isRed(t, 0, 1)).toBe(false)
  })

  it('가로지르는 차로의 차와 같은 자리에 들지 않는다', () => {
    const sim = new TrafficSim(crossing(), kinds)
    sim.setActive([0, 1])
    const [a, b] = [sim.active.get(0)!, sim.active.get(1)!]
    const inside = (c: typeof a) => Array.from({ length: c.n }, (_, i) => i).some((i) => c.s[i] > 297.5 && c.s[i] - sim.kinds[c.kind[i]].length < 302.5)
    let both = 0
    let crossed = 0
    let before = new Map<number, number>()
    run(sim, 30)
    run(sim, 150, () => {
      if (inside(a) && inside(b)) both++
      const now = new Map(Array.from({ length: b.n }, (_, i) => [b.temper[i], b.s[i]]))
      for (const [k, s] of now) if ((before.get(k) ?? 1e9) < 300 && s >= 300) crossed++
      before = now
    })
    expect(both).toBe(0)
    expect(crossed).toBeGreaterThan(8)
  })

  it('끝에 닿은 차를 이어진 차로로 넘긴다', () => {
    const one = straight(300)
    const n = one.count[0]
    const pts = new Float32Array(n * 6)
    pts.set(one.pts)
    for (let i = 0; i < n; i++) pts.set([200 + one.pts[i * 3], 0, 0], (n + i) * 3)
    const sim = new TrafficSim(
      {
        pts,
        speed: new Float32Array(n * 2).fill(12),
        count: new Uint32Array([n, n]),
        gap: new Float32Array([40, 1e6]),
        stops: new Float32Array(0),
        links: new Float32Array([0, 0, 1, 100]),
      },
      kinds,
    )
    sim.setActive([0, 1])
    const b = sim.active.get(1)!
    b.n = 0
    run(sim, 90, () => {
      for (let i = 1; i < b.n; i++) expect(b.s[i - 1]).toBeGreaterThan(b.s[i])
    })
    expect(b.n).toBeGreaterThan(2)
  })

  it('두 바퀴축을 길에 올려 자리와 방향을 낸다', () => {
    const sim = new TrafficSim(straight(900), kinds)
    sim.setActive([0])
    const out = new Float32Array(5)
    const c = sim.active.get(0)!
    sim.place(c, 0, out)
    expect(out[0]).toBeCloseTo(c.s[0] - sim.kinds[c.kind[0]].length / 2, 1)
    expect(out[3]).toBeCloseTo(0)
  })

  it('비탈에서는 길을 따라 기울되 벽처럼 선 토막에서는 12도를 넘지 않는다', () => {
    const tilt = (rise: number) => {
      const road = straight(900)
      for (let i = 0; i < road.count[0]; i++) road.pts[i * 3 + 1] = road.pts[i * 3] * rise
      const sim = new TrafficSim(road, kinds)
      sim.setActive([0])
      const out = new Float32Array(5)
      sim.place(sim.active.get(0)!, 1, out)
      return (out[4] * 180) / Math.PI
    }
    expect(tilt(0.1)).toBeCloseTo((Math.atan(0.1) * 180) / Math.PI, 0)
    expect(tilt(1.5)).toBeCloseTo(12, 3)
    expect(tilt(-1.5)).toBeCloseTo(-12, 3)
  })
})
