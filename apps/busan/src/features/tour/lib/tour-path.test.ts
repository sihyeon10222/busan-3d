import { describe, expect, it } from 'vitest'
import { TourPath, type TourData } from './tour-path'
import { TourPlayer } from './tour-player'

// 직선 1km + 직각으로 꺾인 3km. 방위는 180도를 넘어 이어지는 값이다
const data: TourData = {
  fps: 4,
  hfov: 62,
  parts: [
    { name: 'a', first: 0, last: 20 },
    { name: 'b', first: 20, last: 50 },
  ],
  frames: [
    ...Array.from({ length: 21 }, (_, i) => [i * 50, 100, 0, 170 + i, -5, 0, 0.1]),
    ...Array.from({ length: 30 }, (_, i) => [1000, 100, (i + 1) * 100, 190 + i, -5, 0, 0.1]),
  ],
}

const speeds = (p: TourPath, dt = 0.05) => {
  const out: number[] = []
  for (let t = dt; t <= p.duration; t += dt) out.push((p.distanceAt(t) - p.distanceAt(t - dt)) / dt)
  return out
}

describe('투어의 시간 나누기', () => {
  const path = new TourPath(data, 60)

  it('처음과 끝, 구간의 이음매가 원래 경로의 자리와 맞는다', () => {
    expect(path.duration).toBeCloseTo(60)
    expect(path.poseAt(0).position.toArray()).toEqual([0, 100, 0])
    const end = path.poseAt(path.duration).position
    expect(end.x).toBeCloseTo(1000, 1)
    expect(end.z).toBeCloseTo(3000, 1)
    expect(path.distanceAt(path.parts[0].end)).toBeCloseTo(1000, 3)
  })

  it('뒤로 가지 않고, 멈췄다 출발하며, 이음매에서 속도가 이어진다', () => {
    const v = speeds(path)
    expect(Math.min(...v)).toBeGreaterThanOrEqual(0)
    expect(v[0]).toBeLessThan(2)
    expect(v.at(-1)).toBeLessThan(2)
    const jump = v.slice(1).map((x, i) => Math.abs(x - v[i]))
    expect(Math.max(...jump)).toBeLessThan(2)
  })

  it('방위는 북 기준 시계 방향의 도를 three의 라디안으로 바꾼다', () => {
    expect(path.poseAt(0).yaw).toBeCloseTo((-170 * Math.PI) / 180)
    expect(path.poseAt(0).pitch).toBeCloseTo((-5 * Math.PI) / 180)
  })

  // 자료가 없는 곳(CI)에서는 이 확인만 건너뛴다
  const [load] = Object.values(import.meta.glob<string>('/public/data/tour.json', { query: '?raw', import: 'default' }))
  it('자료에 적힌 시간을 따르고 없으면 210초다', () => {
    expect(new TourPath(data).duration).toBeCloseTo(210)
    expect(new TourPath({ ...data, seconds: 500 }).duration).toBeCloseTo(500)
  })

  // 원본 10구간은 210초, 도시를 한 바퀴 도는 24구간은 514초다
  it.skipIf(!load)('실제 경로도 2분 30초~10분이고 초속 250m, 초당 12도를 넘지 않는다', async () => {
    const p = new TourPath(JSON.parse(await load()) as TourData)
    expect(p.duration).toBeGreaterThan(150)
    expect(p.duration).toBeLessThan(600)
    expect(Math.max(...speeds(p, 0.1))).toBeLessThan(250)
    let turn = 0
    for (let t = 0.1; t < p.duration; t += 0.1) turn = Math.max(turn, Math.abs(p.poseAt(t).yaw - p.poseAt(t - 0.1).yaw) / 0.1)
    expect((turn * 180) / Math.PI).toBeLessThan(12)
  })
})

describe('투어의 시계', () => {
  it('일시정지하면 서서히 서고, 이으면 그 자리에서 다시 간다', () => {
    const p = new TourPlayer(new TourPath(data, 60))
    p.play()
    for (let i = 0; i < 100; i++) p.advance(0.1)
    p.pause()
    const at = p.time
    for (let i = 0; i < 20; i++) p.advance(0.1)
    expect(p.rate).toBe(0)
    expect(p.time - at).toBeGreaterThan(0)
    expect(p.time - at).toBeLessThan(0.8)
    const rest = p.time
    p.play()
    p.advance(0.1)
    expect(p.time).toBeGreaterThan(rest)
    expect(p.time - rest).toBeLessThan(0.05)
  })

  it('끝까지 가면 스스로 끝난다', () => {
    const p = new TourPlayer(new TourPath(data, 60))
    p.play()
    for (let i = 0; i < 700 && p.state === 'playing'; i++) p.advance(0.1)
    expect(p.state).toBe('idle')
  })
})
