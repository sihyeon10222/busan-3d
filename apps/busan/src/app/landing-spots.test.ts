import { describe, expect, it } from 'vitest'
import { decodeSpots, facing, inSight, type Spots } from './landing-spots'

const spot = (open: Record<number, number>, other = 2): Spots => ({
  at: new Float32Array(2),
  open: Uint8Array.from({ length: 16 }, (_, k) => open[k] ?? other),
  rays: 16,
  kind: new Uint8Array(1),
})
const deg = (r: number) => Math.round((-r * 180) / Math.PI + 360) % 360

describe('내려설 자리', () => {
  it('구운 자료를 푼다', () => {
    const s = decodeSpots({
      head: { unit: 2, half: 9000, rays: 16, reach: 2, sections: [] },
      data: { at: Uint16Array.from([18000, 20000]), open: Uint8Array.from([0xf1, 0, 0, 0, 0, 0, 0, 0]), kind: Uint8Array.from([1]) },
    } as never)
    expect([...s.at]).toEqual([0, 1000])
    expect([...s.open.slice(0, 3)]).toEqual([2, 30, 0])
  })

  it('길 양쪽이 트였으면 보던 쪽을 본다', () => {
    // 동서로 난 길(방위 4 = 동, 12 = 서)
    const road = spot({ 3: 6, 4: 28, 5: 6, 11: 6, 12: 30, 13: 6 })
    expect(deg(facing(road, 0, -Math.PI / 3)!.yaw)).toBe(90)
    expect(deg(facing(road, 0, Math.PI / 3)!.yaw)).toBe(270)
  })

  it('옆이 막히거나 짧게 트인 자리일수록 답답하다', () => {
    const [wide, narrow] = [spot({ 0: 30, 1: 12, 15: 12 }), spot({ 0: 16, 1: 4, 15: 12 })].map((s) => facing(s, 0, 0)!.tight)
    expect(wide).toBe(0)
    expect(narrow).toBeGreaterThan(0.8)
  })

  it('15m가 트이지 않았거나 벽에 바싹 붙은 쪽은 보지 않는다', () => {
    expect(facing(spot({ 0: 12, 1: 12, 15: 12 }), 0, 0)).toBeNull()
    expect(facing(spot({ 0: 30, 1: 2, 15: 20 }), 0, 0)).toBeNull()
  })
})

describe('화면의 깊이 없이 가려졌는지 어림하기', () => {
  /** 동 40~60m에 높이 30m 건물 */
  const top = (x: number) => (x > 40 && x < 60 ? 30 : 0)
  const at = (x: number, y = 0) => ({ x, y, z: 0 })

  it('건물 너머의 자리는 가려지고, 높이서 내려다보면 보인다', () => {
    expect(inSight(at(0, 20), at(100), top)).toBe(false)
    expect(inSight(at(0, 160), at(100), top)).toBe(true)
    expect(inSight(at(0, 20), at(36), top)).toBe(true)
  })

  it('자리 바로 곁의 건물은 보지 않는다', () => expect(inSight(at(0, 120), at(64), top)).toBe(true))
})
