import type { Container } from '../shared/lib/container'

/** 걷기 시작하기 좋은 자리들(scripts/web/bake_walls.py): 보도와 골목에서 벽과 차, 나무와 떨어지고 앞이 트인 곳 */
export interface Spots {
  /** 세계 좌표(three)의 x, z */
  at: Float32Array
  /** 자리마다 방위 rays개의 트인 거리(m). 북에서 시계 방향 */
  open: Uint8Array
  rays: number
  /** 0 보도, 1 골목, 2 구역의 바닥, 3 차도 */
  kind: Uint8Array
}

/** 앞이 이만큼(m)은 트여야 한다 */
export const CLEAR = 15
/** 바라보는 쪽의 바로 옆 방위도 이만큼(m)은 트여야 한다. 벽에 붙어 벽을 따라 보면 화면의 절반이 벽이다 */
const SIDE = 4
/** 가장 트인 쪽보다 이만큼(m) 덜 트여도 보던 쪽에 가까우면 그쪽을 본다 */
const PER_TURN = 9

export const decodeSpots = (c: Container): Spots => {
  const { unit, half, rays, reach } = c.head as unknown as { unit: number; half: number; rays: number; reach: number }
  const packed = c.data.open as Uint8Array
  const open = new Uint8Array(packed.length * 2)
  packed.forEach((b, i) => {
    open[i * 2] = (b & 15) * reach
    open[i * 2 + 1] = (b >> 4) * reach
  })
  return { at: Float32Array.from(c.data.at as Uint16Array, (v) => v / unit - half), open, rays, kind: c.data.kind as Uint8Array }
}

/** i번 자리에서 볼 쪽(three의 yaw, 라디안). yaw = 지금 보던 쪽. 트인 쪽이 없으면 null. tight = 답답한 정도 */
export const facing = (s: Spots, i: number, yaw: number) => {
  const free = (k: number) => s.open[i * s.rays + ((k + s.rays) % s.rays)]
  let best: { yaw: number; score: number; tight: number } | null = null
  for (let k = 0; k < s.rays; k++) {
    if (free(k) < CLEAR || Math.min(free(k - 1), free(k + 1)) < SIDE) continue
    const to = (-k / s.rays) * Math.PI * 2
    const turn = Math.abs(Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)))
    const score = free(k) + Math.min(free(k - 1), free(k + 1)) * 0.5 - turn * PER_TURN
    // 트인 거리가 짧거나 바로 옆이 막힌 만큼(0~1)
    const tight = Math.max(0, 28 - free(k)) / 26 + Math.max(0, 8 - Math.min(free(k - 1), free(k + 1))) / 8
    if (!best || score > best.score) best = { yaw: to, score, tight: Math.min(1, tight) }
  }
  return best && { yaw: best.yaw, tight: best.tight }
}

interface Point {
  x: number
  y: number
  z: number
}

/** 살피는 간격(m)과, 자리에서 이만큼(m) 안은 보지 않는다. 지붕 높이는 8m 칸이라 골목의 자리도 건물 안으로 나온다 */
const STRIDE = 8
const BESIDE = 12

/**
 * eye에서 그 자리가 건물이나 산에 가려지지 않는지. topAt = 그 자리에서 가장 높은 것의 높이(땅 + 지붕).
 * 화면의 깊이를 읽을 수 없는 WebGL2에서 쓴다. 지붕은 칸마다의 높이라 어림이다
 */
export const inSight = (eye: Point, spot: Point, topAt: (x: number, z: number) => number) => {
  const [dx, dy, dz] = [spot.x - eye.x, spot.y - eye.y, spot.z - eye.z]
  const flat = Math.hypot(dx, dz)
  const steps = Math.ceil(flat / STRIDE)
  for (let i = 1; i < steps; i++) {
    const k = i / steps
    if (flat * (1 - k) < BESIDE) break
    if (topAt(eye.x + dx * k, eye.z + dz * k) > eye.y + dy * k) return false
  }
  return true
}

/** 답답한 자리는 화면 가운데에서 이만큼 더 먼 것으로 친다 */
export const TIGHT_COST = 0.25
/** 화면에서 고른 자리의 점수에 더하는 몫. 차도 한가운데는 보도와 골목이 멀 때만 고른다 */
export const KIND_COST = [0, 0.02, 0, 0.25]
