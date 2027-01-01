import type { Container } from '../../../shared/lib/container'

/** 타일 한 변(m)과 도시의 반쪽 너비(m) */
const TILE = 1000
const HALF = 9000

export interface FloorTile {
  side: number
  step: number
  /** 0 = 물. 그 밖은 v / unit - base (m) */
  v: Uint16Array
  unit: number
  base: number
}

/** scripts/web/bake_heights.py의 pack()을 되돌린다: 이웃 네 점의 차를 지그재그로 접고 두 바이트로 갈라 둔 것. */
export const decodeFloor = (c: Container): FloorTile => {
  const { side, step, unit, base } = c.head as unknown as { side: number; step: number; unit: number; base: number }
  const b = c.data.z as Uint8Array
  const n = side * side
  const v = new Uint16Array(n)
  for (let i = 0; i < side; i++) {
    let left = 0
    let leftUp = 0
    for (let j = 0; j < side; j++) {
      const k = i * side + j
      const z = b[k] | (b[n + k] << 8)
      const up = i ? v[k - side] : 0
      left = (left + up - leftUp + ((z >> 1) ^ -(z & 1))) & 0xffff
      leftUp = up
      v[k] = left
    }
  }
  return { side, step, v, unit, base }
}

/** 타일 안의 자리(서쪽 변에서 동으로, 북쪽 변에서 남으로 m)의 높이. 네 점 가운데 하나라도 물이면 null */
export const floorOf = (t: FloorTile, east: number, south: number): number | null => {
  const last = t.side - 1 - 1e-6
  const u = Math.min(last, Math.max(0, east / t.step))
  const w = Math.min(last, Math.max(0, south / t.step))
  const i = Math.floor(w)
  const j = Math.floor(u)
  const [a, b] = [u - j, w - i]
  const at = (r: number, c: number) => t.v[r * t.side + c]
  const [p, q, r, s] = [at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)]
  if (!p || !q || !r || !s) return null
  return ((p * (1 - a) + q * a) * (1 - b) + (r * (1 - a) + s * a) * b) / t.unit - t.base
}

/** 세계 좌표(three: x = 동, z = 남)가 든 타일의 이름과 북서쪽 모서리 */
export const tileAt = (x: number, z: number) => {
  const i = Math.floor((x + HALF) / TILE)
  const j = Math.floor((HALF - z) / TILE)
  const two = (v: number) => String(v).padStart(2, '0')
  return { id: `x${two(i)}_y${two(j)}`, west: i * TILE - HALF, north: HALF - (j + 1) * TILE }
}
