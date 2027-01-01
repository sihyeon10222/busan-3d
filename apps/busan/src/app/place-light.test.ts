import { describe, expect, it } from 'vitest'
import { baseExposure, createPlaceLight, openViews, settleExposure } from './place-light'

const spot = (x: number, y: number, z: number, exposure: number) => ({ pos: [x, y, z], back: [0, 0, 1], exposure })
const light = createPlaceLight([spot(0, 400, 0, 1.6), spot(3000, 5, 0, 4.6), spot(3100, 5, 0, 1.9)], () => 0)
const at = (x: number, y: number, z = 0, yaw = 0) => light({ x, y, z, ground: 0, yaw })

describe('돌아다닐 때의 빛', () => {
  it('화각의 제자리에서는 그 화각의 노출이 나온다', () => {
    expect(at(0, 400).exposure).toBeCloseTo(1.6, 1)
    expect(at(3000, 5).exposure).toBeGreaterThan(4)
  })

  it('높이 오르면 하늘 화각의 노출로 이어진다', () => {
    const e = [5, 20, 60, 150, 400].map((y) => at(3000, y).exposure)
    for (let i = 1; i < e.length; i++) expect(e[i]).toBeLessThan(e[i - 1] + 1e-6)
    expect(e.at(-1)).toBeLessThan(2.1)
  })

  it('조금 움직이면 조금만 바뀐다', () => {
    for (let x = 2500; x < 3500; x += 2) expect(Math.abs(at(x + 2, 5).exposure - at(x, 5).exposure)).toBeLessThan(0.1)
  })

  it('화각에서 멀어지면 높이로 정한 기본값으로 돌아간다', () => {
    expect(at(-6000, 3, 2000).exposure).toBeCloseTo(baseExposure(3), 2)
    expect(at(-6000, 300, 2000).exposure).toBeCloseTo(baseExposure(300), 1)
  })

  it('기본값은 눈높이에서 조금 열리고 높이 올라가면 하늘 화각의 값이다', () => {
    expect(baseExposure(2)).toBeCloseTo(1.85)
    expect(baseExposure(300)).toBeCloseTo(1.6)
    expect(baseExposure(30)).toBeGreaterThan(1.6)
    expect(baseExposure(30)).toBeLessThan(1.85)
  })
})

describe('노출을 맞추지 않은 장소', () => {
  const tuned = [spot(0, 400, 0, 1.6), spot(3000, 5, 0, 4.6), spot(3100, 5, 0, 1.9)]
  const rows = [...tuned, { pos: [3040, 4, 0], back: [0, 0, 1] }, { pos: [-6000, 3, 2000], back: [0, 0, 1] }, { pos: [3040, 300, 0], back: [0, 0, 1] }]
  const views = openViews(rows)
  settleExposure(views, () => 0)
  const mixed = createPlaceLight(views, () => 0)

  it('맞춰 둔 장소의 값은 그대로다', () => {
    expect(views.slice(0, 3).map((v) => [v.exposure, v.loose])).toEqual([
      [1.6, undefined],
      [4.6, undefined],
      [1.9, undefined],
    ])
  })

  it('ev는 그 장소의 값에만 더한다', () => {
    const [plain, dimmed] = openViews([
      { pos: [500, 5, 0], back: [0, 0, 1] },
      { pos: [500, 5, 0], back: [0, 0, 1], ev: -1.5 },
    ])
    settleExposure([plain, dimmed], () => 0)
    expect(dimmed.exposure).toBeCloseTo(plain.exposure - 1.5)
  })

  it('맞춰 둔 장소 둘레의 노출을 바꾸지 않는다', () => {
    for (let x = 2500; x < 3500; x += 10) {
      for (const y of [3, 5, 40, 300]) expect(mixed({ x, y, z: 0, ground: 0, yaw: 0 }).exposure).toBe(at(x, y).exposure)
    }
  })

  it('그 자리에서 자유 이동이 쓰는 값을 받는다', () => {
    expect(views[3].loose).toBe(true)
    expect(views[3].exposure).toBe(at(3040, 4).exposure)
    expect(views[3].exposure).toBeGreaterThan(2.2)
    expect(views[4].exposure).toBeCloseTo(baseExposure(3), 2)
    expect(views[5].exposure).toBeLessThan(1.9)
  })
})
