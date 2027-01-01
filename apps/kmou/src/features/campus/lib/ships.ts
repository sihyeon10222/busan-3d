import type { Vector3 } from 'three/webgpu'
import { EYE } from '../../../shared/lib/feature'
import { floorAt, slide, type LevelNav } from './walk'

/** scripts/build_ships.py가 쓴 배 하나. 자리는 묶음의 origin 기준 x, z */
export interface ShipHead {
  name: string
  /** 갑판의 테두리와 높이 */
  deck: number[][]
  y: number
  /** 갑판에 선, 들어가지 않는 집들의 벽 */
  solids?: number[][][]
  /** 현문 사다리: 부두 쪽 끝 a에서 갑판 쪽 끝 b로 */
  gang: { a: number[]; b: number[]; w: number; y0: number }
  /** 밤에 갑판을 비추는 등: x, z(origin 기준), 높이, 세기 */
  lamps: number[][]
}

/**
 * 실습선의 갑판을 걷게 한다. 현문 사다리를 올라 주갑판을 돌 수 있고, 불워크에 막힌다.
 * 거주구와 선교의 속은 건물과 같은 층 파일이라 interiors가 맡는다(거주구의 바깥벽도).
 */
export const createShipWalk = (origin: number[], ships: ShipHead[], groundAt: (x: number, z: number) => number) => {
  const [ox, , oz] = origin
  const navs = ships.map((s) => {
    const { a, b, w } = s.gang
    const d = Math.hypot(b[0] - a[0], b[1] - a[1])
    const nx = ((b[1] - a[1]) / d) * (w / 2)
    const nz = (-(b[0] - a[0]) / d) * (w / 2)
    // 사다리의 아래 끝은 그려진 부두의 높이에 맞춘다
    const y0 = groundAt(ox + a[0], oz + a[1])
    const walls: number[] = []
    const ring = (pts: number[][], skip?: number[]) =>
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length]
        // 현문이 닿는 자리의 불워크는 틔운다
        if (skip && Math.hypot((p[0] + q[0]) / 2 - skip[0], (p[1] + q[1]) / 2 - skip[1]) < 3.2) return
        walls.push(p[0], p[1], q[0], q[1])
      })
    ring(s.deck, b)
    for (const q of s.solids ?? []) ring(q)
    const nav: LevelNav = {
      y: Math.min(y0, s.y) - 1,
      h: 40,
      walls: new Float32Array(walls),
      floors: [{ poly: s.deck, y: s.y }],
      ramps: [
        {
          poly: [
            [a[0] + nx, a[1] + nz],
            [b[0] + nx, b[1] + nz],
            [b[0] - nx, b[1] - nz],
            [a[0] - nx, a[1] - nz],
          ],
          a,
          b,
          y0,
          y1: s.y,
        },
      ],
    }
    const xs = [...s.deck, a].map((p) => p[0])
    const zs = [...s.deck, a].map((p) => p[1])
    return { nav, deck: s.y, box: [Math.min(...xs) - 2, Math.min(...zs) - 2, Math.max(...xs) + 2, Math.max(...zs) + 2], name: s.name }
  })
  let aboard: string | null = null
  /** 갑판이나 현문 사다리를 딛고 있는지 */
  let standing = false
  return {
    /** 갑판이나 사다리 위면 설 자리를, 아니면 null */
    walk(from: Vector3, to: Vector3, feet = from.y - EYE): Vector3 | null {
      const x = to.x - ox
      const z = to.z - oz
      for (const s of navs) {
        if (x < s.box[0] || z < s.box[1] || x > s.box[2] || z > s.box[3]) continue
        // 갑판 높이에 올라선 뒤에만 불워크에 막힌다(부두에서는 배 밑을 지나는 셈이라 걸리지 않는다)
        const on = feet > s.deck - 0.6
        const [px, pz] = on ? slide(s.nav.walls, from.x - ox, from.z - oz, x, z, 0.3) : [x, z]
        const y = floorAt([s.nav], px, pz, feet)
        if (y === null) continue
        aboard = y > s.deck - 0.6 ? s.name : aboard
        standing = true
        return to.clone().set(px + ox, y + EYE, pz + oz)
      }
      aboard = null
      standing = false
      return null
    },
    /** 지금 올라 있는 배의 이름 */
    aboard: () => aboard,
    standing: () => standing,
    /** 배마다의 가운데(세계 좌표). 발전기 소리가 여기서 난다 */
    centres: navs.map((s) => ({ x: ox + (s.box[0] + s.box[2]) / 2, y: s.deck, z: oz + (s.box[1] + s.box[3]) / 2 })),
  }
}
