import type { Container } from '../../../shared/lib/container'
import type { Surface } from '../../../shared/lib/feature'
import { AREA_SIZE } from '../../../shared/tsl/world'

/** 바닥에 깐 재질 -> 바닥의 갈래. 같은 종류의 방이라도 건물의 나이에 따라 바닥이 다르다(scripts/kit/finish.py) */
const LAID: Record<string, Surface> = {
  terrazzo: 'terrazzo',
  vinyl_beige: 'vinyl',
  vinyl_gray: 'vinyl',
  carpet: 'carpet',
  wood_floor: 'wood',
  tile_floor: 'tile',
  rubber_base: 'rubber',
  concrete_smooth: 'concrete',
}
/** 바닥 재질을 적지 않은 층 파일을 위한 방 종류마다의 바닥 */
const ROOM_FLOOR: Record<string, Surface> = {
  corridor: 'terrazzo',
  meeting: 'carpet',
  wc_m: 'tile',
  wc_f: 'tile',
  stair: 'stairs',
  dorm: 'wood',
  lounge: 'wood',
  court: 'wood',
  reading: 'carpet',
  stacks: 'carpet',
  auditorium: 'carpet',
  fitness: 'rubber',
  cafeteria: 'terrazzo',
  shop: 'terrazzo',
  laundry: 'tile',
  locker: 'tile',
  workshop: 'concrete',
  storage: 'concrete',
}
/** ship = 배의 방. 배는 돌바닥과 마루를 비닐로 바꿔 짓는다(scripts/kit/ship_rooms.py의 SWAP) */
export const roomFloor = (kind: string, ship = false, laid = ''): Surface => {
  const f = (kind === 'stair' ? undefined : LAID[laid]) ?? ROOM_FLOOR[kind] ?? 'vinyl'
  return ship && (f === 'terrazzo' || f === 'wood') ? 'vinyl' : f
}

/** 지면의 재질 -> 바닥의 갈래 */
const GROUND: Record<string, Surface> = {
  asphalt: 'asphalt',
  paver: 'paving',
  concrete_ground: 'concrete',
  concrete_slab: 'concrete',
  lawn: 'grass',
  turf: 'grass',
  forest_floor: 'leaves',
  soil: 'soil',
  sand: 'sand',
  pebble: 'rock',
  rock: 'rock',
}
/** 바닥을 적어 두는 칸의 크기(m) */
const CELL = 2

/**
 * 그려지는 지면의 삼각형을 칸에 칠해, 한 자리의 바닥을 묻는 함수를 만든다.
 * 지면의 형상은 GPU에 올린 뒤 버려지므로 받았을 때 한 번 칠해 둔다. 따로 자료를 받지 않아 그림과 어긋날 일이 없다.
 */
export const createGroundSurface = (c: Pick<Container, 'head' | 'data'>, size = AREA_SIZE) => {
  const names = c.head.materials as string[]
  const kinds: (Surface | null)[] = [null]
  const codeOf = names.map((n) => (GROUND[n] ? kinds.push(GROUND[n]) - 1 : 0))
  const side = Math.ceil(size / CELL)
  const grid = new Uint8Array(side * side)
  const pos = c.data.s_pos
  const mat = c.data.s_mat
  const idx = c.data.s_idx
  const to = (v: number) => (v + size / 2) / CELL - 0.5
  const row = (v: number) => Math.min(side - 1, Math.max(0, v))
  for (let t = 0; t < idx.length; t += 3) {
    const code = codeOf[mat[idx[t] * 4]]
    if (!code) continue
    const [i, j, k] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3]
    const ax = to(pos[i])
    const az = to(pos[i + 2])
    const bx = to(pos[j])
    const bz = to(pos[j + 2])
    const cx = to(pos[k])
    const cz = to(pos[k + 2])
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
    if (Math.abs(area) < 1e-6) continue
    const x1 = row(Math.floor(Math.max(ax, bx, cx)))
    const z1 = row(Math.floor(Math.max(az, bz, cz)))
    for (let z = row(Math.ceil(Math.min(az, bz, cz))); z <= z1; z++)
      for (let x = row(Math.ceil(Math.min(ax, bx, cx))); x <= x1; x++) {
        const u = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) / area
        const v = ((cx - x) * (az - z) - (cz - z) * (ax - x)) / area
        if (u >= 0 && v >= 0 && u + v <= 1) grid[z * side + x] = code
      }
  }
  return (x: number, z: number): Surface | null => {
    const u = Math.round(to(x))
    const v = Math.round(to(z))
    return u < 0 || v < 0 || u >= side || v >= side ? null : kinds[grid[v * side + u]]
  }
}

/** 다각형의 넓이(㎡) */
export const areaOf = (poly: number[][]) => {
  let sum = 0
  poly.forEach(([x, z], i) => {
    const [nx, nz] = poly[(i + 1) % poly.length]
    sum += x * nz - nx * z
  })
  return Math.abs(sum) / 2
}
