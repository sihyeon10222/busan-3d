import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { Container } from '../../../shared/lib/container'
import { EYE, WalkMap } from './walk'

/** 20m x 20m, 바닥 3m. 동쪽 10m에 남북으로 선 벽, 북쪽 끝 3m는 물. 남서쪽 모서리가 (100, 200). */
const map = (posts: { x: number; z: number; r: number }[] = [], wall = [110, 200, 110, 214]) => {
  const n = 21
  const z = new Uint16Array(n * n).fill((3 + 20) * 100)
  const free = new Uint8Array(n * n).fill(1)
  for (let i = 0; i < n * 3; i++) free[n * n - 1 - i] = 0
  const c = {
    head: { sections: [], size: [n, n], origin: [100, 200] },
    data: { z, free, walls: new Float32Array(wall) },
  } as unknown as Container
  return new WalkMap(c, posts)
}
const at = (x: number, north: number) => new Vector3(x, 3 + EYE, -north)

describe('WalkMap', () => {
  it('구역의 바닥 높이를 주고, 밖과 물 위에서는 null이다', () => {
    expect(map().height(105, -205)).toBeCloseTo(3)
    expect(map().height(50, -205)).toBeNull()
    expect(map().height(105, -219.4)).toBeNull()
  })

  it('빈 곳에서는 가려는 자리로 가고 눈높이를 맞춘다', () => {
    const p = map().walk(at(103, 205), at(104, 205).setY(99))
    expect(p.x).toBeCloseTo(104)
    expect(p.y).toBeCloseTo(3 + EYE)
  })

  it('벽을 뚫지 못하고 벽을 따라 미끄러진다', () => {
    const p = map().walk(at(109, 205), at(112, 207))
    expect(p.x).toBeLessThan(110)
    expect(-p.z).toBeGreaterThan(205.5)
  })

  it('한 걸음이 길어도 벽을 건너뛰지 않는다', () => {
    expect(map().walk(at(103, 205), at(118, 205)).x).toBeLessThan(110)
  })

  it('거꾸로 놓인 벽의 끝이 칸 경계(8m)를 조금 넘어도 막는다', () => {
    for (const wall of [
      [110, 207.5, 110, 216.5],
      [110, 216.5, 110, 207.5],
    ]) {
      let p = at(108, 207.7)
      for (let i = 0; i < 60; i++) p = map([], wall).walk(p, p.clone().setX(p.x + 0.07))
      expect(p.x).toBeLessThan(110)
    }
  })

  it('기둥을 돌아간다', () => {
    const p = map([{ x: 105, z: -205, r: 0.3 }]).walk(at(104, 205.1), at(105, 205.1))
    expect(Math.hypot(p.x - 105, -p.z - 205)).toBeGreaterThan(0.55)
  })

  it('물로는 들어가지 않는다', () => {
    const from = at(105, 217)
    expect(map().walk(from, at(105, 219.5)).z).toBeCloseTo(from.z)
  })

  it('디딜 수 없는 자리에서 시작하면 가까운 디딜 곳으로 옮긴다', () => {
    const p = map().walk(at(105, 219.4), at(105, 219.5))
    expect(-p.z).toBeLessThan(218.6)
    expect(p.y).toBeCloseTo(3 + EYE)
    expect(Math.hypot(p.x - 105, -p.z - 219.4)).toBeLessThan(3)
  })

  describe('구역의 가장자리', () => {
    /** 40m x 40m의 트인 땅. 북동쪽 20m x 20m가 빠진 ㄴ자 경계. 남서쪽 모서리가 (0, 0) */
    const corner: [number, number][] = [
      [0, 0],
      [40, 0],
      [40, 20],
      [20, 20],
      [20, 40],
      [0, 40],
      [0, 0],
    ]
    const land = (outline = corner) => {
      const n = 121
      const c = {
        head: { sections: [], size: [n, n], origin: [-40, -40] },
        data: { z: new Uint16Array(n * n).fill(2300), free: new Uint8Array(n * n).fill(1), walls: new Float32Array(0) },
      } as unknown as Container
      return new WalkMap(c, [], outline)
    }
    /** 한 방향으로 seconds초 동안 60번씩 걷는다(초속 11m) */
    const stroll = (w: WalkMap, from: Vector3, east: number, north: number, seconds = 8) => {
      let p = from
      const k = 11 / 60 / Math.hypot(east, north)
      for (let i = 0; i < seconds * 60; i++) p = w.walk(p, new Vector3(p.x + east * k, p.y, p.z - north * k))
      return p
    }

    it('경계에서 6m 안쪽에 막히고, 계속 걸어도 새어 나가지 않는다', () => {
      const p = stroll(land(), at(30, 10), 0, -1, 30)
      expect(-p.z).toBeCloseTo(6, 3)
      expect(p.x).toBeCloseTo(30, 3)
    })

    it('비스듬히 닿으면 벽처럼 미끄러져 모서리에서 선다', () => {
      const p = stroll(land(), at(12, 10), 1, -0.5)
      expect(p.x).toBeCloseTo(34, 1)
      expect(-p.z).toBeCloseTo(6, 1)
    })

    it('안으로 꺾인 모서리는 둥글게 돌아간다', () => {
      const p = stroll(land(), at(34, 10), -0.3, 1, 1.5)
      expect(Math.hypot(p.x - 20, -p.z - 20)).toBeGreaterThan(5.9)
      expect(stroll(land(), at(30, 10), -1, 0.3).x).toBeCloseTo(6, 1)
    })

    it('한 걸음이 길어도 경계를 건너뛰지 않는다', () => {
      const p = land().walk(at(10, 10), at(10, -35))
      expect(-p.z).toBeGreaterThan(5.9)
    })

    it('밖에서 걷기 시작한 사람은 드나들 수 있다', () => {
      const w = land()
      const inside = stroll(w, at(10, -10), 0, 1, 2)
      expect(-inside.z).toBeGreaterThan(9)
      expect(-stroll(w, inside, 0, -1, 3).z).toBeLessThan(-8)
    })

    it('경계 밖인데 격자 안인 빈칸은 막지 않는다', () => {
      const n = 121
      const free = new Uint8Array(n * n)
      // 경계 안쪽만 디딜 수 있다고 적힌 격자(광안리처럼 경계가 들쭉날쭉한 구역)
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) free[j * n + i] = i >= 40 && j >= 40 && i <= 80 && j <= 80 && !(i > 60 && j > 60) ? 1 : 0
      const c = {
        head: { sections: [], size: [n, n], origin: [-40, -40] },
        data: { z: new Uint16Array(n * n).fill(2300), free, walls: new Float32Array(0) },
      } as unknown as Container
      const p = stroll(new WalkMap(c, [], corner), at(30, 35), 1, 0, 1)
      expect(p.x).toBeCloseTo(41, 0)
      expect(-p.z).toBeCloseTo(35, 3)
    })

    it('밖을 걷다가 안으로 날아와 다시 걸으면 막는다', () => {
      const w = land()
      stroll(w, at(10, -10), 1, 0, 1)
      expect(-stroll(w, at(10, 12), 0, -1).z).toBeCloseTo(6, 3)
    })

    it('가장자리 띠에서 시작하면 안으로는 가고 더 나가지는 않는다', () => {
      expect(-stroll(land(), at(10, 2), 0, -1).z).toBeCloseTo(2, 3)
      expect(-stroll(land(), at(10, 2), 0, 1, 1).z).toBeGreaterThan(12)
    })

    it('벽에 기대어 가장자리를 따라 밀어도 조금씩 새어 나가지 않는다', () => {
      const n = 121
      const wall = (w: number[]) =>
        new WalkMap(
          {
            head: { sections: [], size: [n, n], origin: [-40, -40] },
            data: { z: new Uint16Array(n * n).fill(2300), free: new Uint8Array(n * n).fill(1), walls: new Float32Array(w) },
          } as unknown as Container,
          [],
          corner,
        )
      for (const w of [
        [10, 6.2, 30, 6.5],
        [20, 0, 24, 14],
        [24, 0, 20, 14],
      ])
        for (const [east, north] of [
          [1, -1],
          [-1, -1],
          [0, -1],
        ])
          expect(-stroll(wall(w), at(22 - east * 6, 8), east, north, 20).z).toBeGreaterThan(5.999)
    })

    it('경계를 주지 않으면 막지 않는다', () => {
      expect(-stroll(land([]), at(10, 10), 0, -1, 2).z).toBeLessThan(-8)
    })
  })
})
