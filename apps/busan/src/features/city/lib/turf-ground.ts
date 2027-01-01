import { DATA_REACH, unpackClass } from './surface-codes'

/** 풀을 놓는 칸의 한 변(m). 걷는 바닥의 격자(2m)와 같아야 네 모서리의 높이가 그려진 땅과 맞는다 */
export const CELL = 2
/** 분류 그림의 초록 채널(0~255) → 포장 가장자리까지의 거리(m, 밖이 +) */
export const toRoad = (g: number) => ((g - 128) / 127) * DATA_REACH
/** 이만큼(m) 길에서 떨어진 점이라야 걷는 바닥의 높이가 흙바닥의 것이다. 그 안쪽은 턱을 올라선 길의 높이가 섞인다 */
const CLEAR = 0.4

/** 자리에서 읽는 두 값. height는 그려진 바닥의 높이(모르면 null), road는 포장 가장자리까지의 거리 */
export interface Probe {
  height(x: number, z: number): number | null
  road(x: number, z: number): number
}

/**
 * 격자점의 흙바닥 높이. 길에 걸친 점은 길 면의 높이(턱 14cm)를 담고 있어 그대로 쓰면 길가의 풀이 떠오른다.
 * 그런 점은 길에서 먼 쪽의 두 점으로 이어 어림한다.
 */
export const soilHeight = (p: Probe, x: number, z: number): number | null => {
  const own = p.height(x, z)
  if (own === null || p.road(x, z) > CLEAR) return own
  let sum = 0
  let n = 0
  for (const [dx, dz] of [
    [CELL, 0],
    [-CELL, 0],
    [0, CELL],
    [0, -CELL],
  ]) {
    const [ax, az, bx, bz] = [x + dx, z + dz, x + dx * 2, z + dz * 2]
    if (p.road(ax, az) <= CLEAR) continue
    const a = p.height(ax, az)
    if (a === null) continue
    const b = p.road(bx, bz) > CLEAR ? p.height(bx, bz) : null
    // 비탈의 기울기를 잇되 축대처럼 꺾인 자리에서는 튀지 않게 묶는다
    sum += a + (b === null ? 0 : Math.max(-1.2, Math.min(1.2, a - b)))
    n++
  }
  return n ? sum / n : own
}

/** 칸 네 모서리의 높이에서 잰 비탈의 기울기(m/m) */
export const leanOf = (c: ArrayLike<number>) => Math.hypot((c[1] + c[3] - c[0] - c[2]) / (2 * CELL), (c[2] + c[3] - c[0] - c[1]) / (2 * CELL))

/** 포장으로 분류됐어도 풀로 덮이는 비탈(slope-turf.ts)의 기울기 */
export const BANK = 0.36
/** 이보다 가파르면(m/m) 축대나 계단이 걸친 칸이다. 거기 세운 풀은 벽에서 돋아난 것처럼 보인다 */
export const CLIFF = 1.05

const cellKey = (i: number, j: number) => (i + 8192) * 16384 + (j + 8192)

/** 칸을 자르는 반평면: (칸 안의 자리) · (x, z) + d > 0 인 쪽에만 풀이 난다 */
export type Cut = [x: number, z: number, d: number]
/** 자르지 않는다 */
export const WHOLE: Cut = [0, 0, 9]

/**
 * 산책로(props/walks.json)에 걸친 칸마다 풀이 남는 반평면. 산책로는 풀밭 위에 얹힌 형상이라 분류 그림에는 풀로 남아 있다.
 * points는 [동, 북, 높이, 반너비]이고 이어진 점은 5m쯤 떨어져 있다. 칸이 통째로 길 안이면 null
 */
export const pathCuts = (points: readonly (readonly number[])[]) => {
  const best = new Map<number, { gap: number; cut: Cut }>()
  const mark = (x: number, z: number, r: number) => {
    const wide = r + CELL
    for (let i = Math.floor((x - wide) / CELL); i <= Math.floor((x + wide) / CELL); i++)
      for (let j = Math.floor((z - wide) / CELL); j <= Math.floor((z + wide) / CELL); j++) {
        const [cx, cz] = [(i + 0.5) * CELL - x, (j + 0.5) * CELL - z]
        const far = Math.hypot(cx, cz)
        const key = cellKey(i, j)
        const gap = far - r
        if (gap > CELL || (best.get(key)?.gap ?? Infinity) <= gap) continue
        const [nx, nz] = far > 1e-3 ? [cx / far, cz / far] : [1, 0]
        best.set(key, { gap, cut: [nx, nz, (i * CELL - x) * nx + (j * CELL - z) * nz - r] })
      }
  }
  points.forEach((p, k) => {
    const next = points[k + 1]
    const gap = next ? Math.hypot(next[0] - p[0], next[1] - p[1]) : Infinity
    // 이어진 점은 0.5m마다 채운다. 성기면 풀의 가장자리가 물결친다
    const steps = gap < 9 ? Math.ceil(gap * 2) : 1
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const [e, n] = next && steps > 1 ? [p[0] + (next[0] - p[0]) * t, p[1] + (next[1] - p[1]) * t] : [p[0], p[1]]
      mark(e, -n, p[3])
    }
  })
  return (i: number, j: number): Cut | null => {
    const b = best.get(cellKey(i, j))
    return !b ? WHOLE : b.gap < -CELL * 0.75 ? null : b.cut
  }
}

const GROWS = new Set([5, 6, 7, 8])
/** 부지가 풀로 덮이려면 벽과 길에서 이만큼(m) 떨어진 트인 비탈이어야 한다. 가게 앞의 좁은 턱에도 높이 차가 잡힌다 */
export const OPEN = { wall: 1.3, road: 1 }
/** 이 화소에 풀이 날 수 있는지. 부지와 포장은 트인 비탈에서만. wall, road = 벽과 길까지의 거리(m) */
export const grows = (packed: number, lean: number, wall = 9, road = 9) => {
  if (lean > CLIFF) return false
  const { cls } = unpackClass(packed)
  return GROWS.has(cls) || (lean > BANK && wall > OPEN.wall && road > OPEN.road && cls >= 9 && cls !== 17)
}
