import { describe, expect, it } from 'vitest'
import { TrafficSim, makeRandom, type Lane, type Zone } from './traffic-sim'

/** 반지름 r의 고리 길. 서로 두 번 엇갈리는 고리 둘로 시험한다 */
const ring = (cx: number, r: number): Lane & { length: number } => {
  const pts: number[] = []
  for (let i = 0; i <= 120; i++) pts.push(cx + Math.cos((i / 120) * 2 * Math.PI) * r, Math.sin((i / 120) * 2 * Math.PI) * r)
  return { pts, speed: 7, next: [], length: 2 * 120 * r * Math.sin(Math.PI / 120) }
}
const world = () => {
  const a = ring(0, 40)
  const b = ring(50, 40)
  a.next = [0]
  b.next = [1]
  // 두 고리가 엇갈리는 각은 ±51.3도(왼쪽 고리)와 180∓51.3도(오른쪽 고리)다
  const at = (l: { length: number }, deg: number): [number, number] => [(deg / 360) * l.length - 6, (deg / 360) * l.length + 6]
  const zones: Zone[] = [
    [0, ...at(a, 51.3), 1, ...at(b, 128.7)],
    [0, ...at(a, 308.7), 1, ...at(b, 231.3)],
  ]
  return new TrafficSim([a, b], zones, makeRandom(5))
}
/** 두 차의 동그라미 가운데가 가장 가까운 거리 */
const closest = (sim: TrafficSim) => {
  const all = sim.cars.map((c) => sim.circles(c))
  let min = Infinity
  all.forEach((p, i) => all.slice(i + 1).forEach((q) => p.forEach((a) => q.forEach((b) => (min = Math.min(min, Math.hypot(a[0] - b[0], a[1] - b[1])))))))
  return min
}

describe('차의 흐름', () => {
  it('십 분을 달려도 서로 겹치지 않고 멈춰 버리지 않는다', () => {
    const sim = world()
    for (let i = 0; i < 12; i++) sim.add(0, 4.6)
    expect(sim.cars.length).toBeGreaterThan(8)
    let min = Infinity
    let last = 0
    for (let t = 0; t < 600; t += 0.1) {
      sim.step(0.1)
      min = Math.min(min, closest(sim))
      if (t > 540) last += sim.cars.reduce((s, c) => s + c.v, 0) / sim.cars.length / 600
    }
    // 차 폭이 1.9m다
    expect(min).toBeGreaterThan(1.9)
    expect(last).toBeGreaterThan(1.5)
  })

  it('길목을 맡아 두고 기다리던 차가 사라져도 그 길목이 막히지 않는다', () => {
    const sim = world()
    while (new Set(sim.cars.map((c) => c.lane)).size < 2) {
      const car = sim.add(0, 4.6)!
      if (sim.cars.some((c) => c !== car && c.lane === car.lane)) sim.remove(car)
    }
    const waits = sim.cars.find((c) => c.lane === 0)!
    const other = sim.cars.find((c) => c.lane === 1)!
    // 오른쪽 고리의 차를 엇갈리는 구간의 끝에 세워 두면, 왼쪽 고리의 차가 그 앞에서 기다리다 구간을 맡아 둔다
    const a = (128.7 / 180) * Math.PI + 9 / 40
    sim.obstacles = [{ body: [[50 + Math.cos(a) * 40, Math.sin(a) * 40, 1]] }]
    for (let t = 0; t < 200 && waits.wait < 6; t += 0.1) sim.step(0.1)
    expect(waits.wait).toBeGreaterThan(5)
    sim.remove(waits)
    sim.obstacles = []
    const from = other.run
    sim.step(120)
    expect(other.run - from).toBeGreaterThan(300)
  })

  it('길을 막은 버스 앞에서 멈추고, 비키면 다시 간다', () => {
    const sim = world()
    const car = sim.add(0, 4.6)!
    const p = [0, 0]
    sim.place(car, 30, p)
    sim.obstacles = [{ body: [[p[0], p[1], 1.3]] }]
    sim.step(40)
    const front = [0, 0]
    sim.place(car, 0, front)
    expect(car.v).toBeLessThan(0.05)
    const left = Math.hypot(front[0] - p[0], front[1] - p[1])
    expect(left).toBeGreaterThan(1.3)
    expect(left).toBeLessThan(8)
    sim.obstacles = []
    sim.step(8)
    expect(car.v).toBeGreaterThan(2)
  })

  it('회전 교차로에는 둘까지만 들어가고, 온 차례대로 모두 지나간다', () => {
    // 네 길이 한 고리에 들어왔다 나간다. 호마다 길이 10m, 들고 나는 길은 60m
    const lanes: Lane[] = []
    const R = 6.4
    const on = (deg: number, r: number) => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r]
    const curve = (a: number, b: number) => Array.from({ length: 9 }, (_, i) => on(a + ((b - a) * i) / 8, R)).flat()
    for (let k = 0; k < 4; k++) lanes.push({ pts: curve(k * 90, k * 90 + 90), speed: 5, next: [(k + 1) % 4, 8 + ((k + 1) % 4)] })
    for (let k = 0; k < 4; k++) lanes.push({ pts: [...on(k * 90 - 12, 70), ...on(k * 90, R)], speed: 7, next: [k] })
    // 나간 차는 옆 길의 들어오는 차로로 돌아온다
    for (let k = 0; k < 4; k++)
      lanes.push({ pts: [...on(k * 90, R), ...on(k * 90 + 12, 70), ...on(k * 90 + 40, 90), ...on(k * 90 + 78, 70)], speed: 7, next: [4 + ((k + 1) % 4)] })
    const zones: Zone[] = [0, 1, 2, 3].map((k) => [k, 0, 3, 4 + k, 55, 63.8])
    const sim = new TrafficSim(lanes, zones, makeRandom(3), [[0, 1, 2, 3]])
    for (let i = 0; i < 14; i++) sim.add(0, 4.6)
    expect(sim.cars.length).toBeGreaterThan(9)
    let most = 0
    let longest = 0
    for (let t = 0; t < 900; t += 0.1) {
      sim.step(0.1)
      most = Math.max(most, sim.cars.filter((c) => c.lane < 4).length)
      longest = Math.max(longest, ...sim.cars.map((c) => c.still))
    }
    expect(most).toBeLessThanOrEqual(2)
    expect(longest).toBeLessThan(60)
  })

  it('버스는 정해진 고리를 돌며 정류장마다 선다', () => {
    const line = (x0: number, z0: number, x1: number, z1: number, next: number): Lane => ({ pts: [x0, z0, x1, z1], speed: 8, next: [next] })
    const sim = new TrafficSim([line(0, 0, 100, 0, 1), line(100, 0, 100, 80, 2), line(100, 80, 0, 80, 3), line(0, 80, 0, 0, 0)], [], makeRandom(1))
    const stops = [
      { i: 0, s: 40 },
      { i: 2, s: 50 },
    ]
    const bus = sim.addBus(10.8, 1.25, [0, 1, 2, 3], stops, 5)
    sim.step(4)
    expect(bus.v).toBe(0)
    const stood: string[] = []
    for (let t = 0; t < 240; t += 0.1) {
      sim.step(0.1)
      const at = `${bus.lane}:${Math.round(bus.s)}`
      if (bus.still > 5 && stood[stood.length - 1] !== at) stood.push(at)
    }
    expect(stood.length).toBeGreaterThan(3)
    expect(stood.every((s) => s === '0:40' || s === '2:50' || s === '2:49' || s === '0:39')).toBe(true)
  })

  it('차로를 따라 앞으로 나아가고, 굽은 길에서는 천천히 간다', () => {
    const wide = world()
    const car = wide.add(0, 4.6)!
    wide.step(30)
    expect(car.run).toBeGreaterThan(100)
    expect(car.v).toBeLessThanOrEqual(7 * car.temper + 0.01)
    const tight = new TrafficSim([{ ...ring(0, 9), next: [0] }], [], makeRandom(2))
    const slow = tight.add(0, 4.6)!
    tight.step(30)
    // 반지름 9m, 옆 가속 1.9m/s²이면 초속 4.1m쯤이다
    expect(slow.v).toBeLessThan(5)
  })
})
