import type { Container } from '../../../shared/lib/container'

/** 몸의 반지름(m). 벽에 붙어도 카메라의 가까운 면(0.3m)이 벽을 뚫지 않을 만큼. 구운 벽이 0.08m 두꺼워 폭 1.2m 골목에 0.28m가 남는다 */
const BODY = 0.38
/** 한 번에 옮기는 걸음(m). 몸보다 짧아야 얇은 담을 건너뛰지 않는다 */
const PACE = 0.25
/** 선분을 찾는 칸(m) */
const CELL = 4
/** 벽 사이에 끼어 몸이 이만큼 못 들어가면 그 걸음은 하지 않는다 */
const SQUEEZE = 0.6
/** 가까운 빈자리를 찾는 간격(m) */
const RING = 0.75

type Point = [number, number]

/** 선분 a-b에서 p에 가장 가까운 점 */
const nearestOn = (s: ArrayLike<number>, k: number, x: number, y: number): Point => {
  const [ax, ay] = [s[k], s[k + 1]]
  const [dx, dy] = [s[k + 2] - ax, s[k + 3] - ay]
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / Math.max(dx * dx + dy * dy, 1e-9)))
  return [ax + dx * t, ay + dy * t]
}

/** 두 선분이 서로를 가로지르는지 */
const crosses = (s: ArrayLike<number>, k: number, x0: number, y0: number, x1: number, y1: number) => {
  const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax)
  const [ax, ay, bx, by] = [s[k], s[k + 1], s[k + 2], s[k + 3]]
  return side(ax, ay, bx, by, x0, y0) * side(ax, ay, bx, by, x1, y1) < 0 && side(x0, y0, x1, y1, ax, ay) * side(x0, y0, x1, y1, bx, by) < 0
}

/**
 * 타일 하나의 걷기를 막는 벽(scripts/web/bake_walls.py). 건물, 담, 축대의 다각형을 선분으로 풀어 칸마다 나눠 둔다.
 * 좌표는 three 세계 좌표의 x와 z다.
 */
export class WallTile {
  private readonly lines: Float32Array
  private readonly cells = new Map<number, number[]>()
  /** 가로줄(CELL마다)에 걸친 선분. 안쪽인지를 짝홀로 셀 때 쓴다 */
  private readonly rows = new Map<number, number[]>()
  /** 벽이 있는 네모 [서, 북, 동, 남] */
  readonly box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]

  constructor(rings: ArrayLike<number>, ends: ArrayLike<number>, scale: number, west: number, north: number) {
    const total = ends.length ? ends[ends.length - 1] : 0
    this.lines = new Float32Array(total * 4)
    const put = (m: Map<number, number[]>, key: number, k: number) => {
      const a = m.get(key)
      if (a) a.push(k)
      else m.set(key, [k])
    }
    for (let r = 0, from = 0; r < ends.length; from = ends[r++])
      for (let i = from; i < ends[r]; i++) {
        const j = i + 1 < ends[r] ? i + 1 : from
        const [x0, y0] = [west + rings[i * 2] * scale, north + rings[i * 2 + 1] * scale]
        const [x1, y1] = [west + rings[j * 2] * scale, north + rings[j * 2 + 1] * scale]
        const k = i * 4
        this.lines.set([x0, y0, x1, y1], k)
        const [l, t, q, b] = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]
        this.box[0] = Math.min(this.box[0], l)
        this.box[1] = Math.min(this.box[1], t)
        this.box[2] = Math.max(this.box[2], q)
        this.box[3] = Math.max(this.box[3], b)
        // 몸과 걸음이 옆 칸에 있어도 닿으므로 1m 넓게 넣는다
        for (let v = Math.floor((t - 1) / CELL); v <= Math.floor((b + 1) / CELL); v++)
          for (let u = Math.floor((l - 1) / CELL); u <= Math.floor((q + 1) / CELL); u++) put(this.cells, u * 65536 + v, k)
        for (let v = Math.floor(t / CELL); v <= Math.floor(b / CELL); v++) put(this.rows, v, k)
      }
  }

  covers(x: number, z: number) {
    const [w, n, e, s] = this.box
    return x > w - 1 && x < e + 1 && z > n - 1 && z < s + 1
  }

  private near(x: number, z: number) {
    return this.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? []
  }

  /** 건물이나 담의 속인지 */
  inside(x: number, z: number) {
    let odd = false
    const s = this.lines
    for (const k of this.rows.get(Math.floor(z / CELL)) ?? []) {
      const [ax, ay, bx, by] = [s[k], s[k + 1], s[k + 2], s[k + 3]]
      if (ay > z !== by > z && x < ((bx - ax) * (z - ay)) / (by - ay) + ax) odd = !odd
    }
    return odd
  }

  /** 가장 가까운 벽까지의 거리(m). 1m보다 멀면 1 */
  gap(x: number, z: number) {
    let d = 1
    for (const k of this.near(x, z)) {
      const [px, pz] = nearestOn(this.lines, k, x, z)
      d = Math.min(d, Math.hypot(x - px, z - pz))
    }
    return d
  }

  /** 몸이 벽에 닿으면 닿지 않을 만큼 밀어낸 자리 */
  push(x: number, z: number): Point {
    for (const k of this.near(x, z)) {
      const [px, pz] = nearestOn(this.lines, k, x, z)
      const d = Math.hypot(x - px, z - pz)
      if (d >= BODY || d < 1e-6) continue
      x = px + ((x - px) / d) * BODY
      z = pz + ((z - pz) / d) * BODY
    }
    return [x, z]
  }

  /** a에서 b로 가는 걸음이 벽을 가로지르는지 */
  blocks(a: Point, b: Point) {
    const hit = (list: number[]) => list.some((k) => crosses(this.lines, k, a[0], a[1], b[0], b[1]))
    return hit(this.near(...a)) || hit(this.near(...b))
  }
}

export const decodeWalls = (c: Container, west: number, north: number) => {
  const { unit, pad } = c.head as unknown as { unit: number; pad: number }
  return new WallTile(c.data.rings as Uint16Array, c.data.ends as Uint32Array, 1 / unit, west - pad, north - pad)
}

const inside = (tiles: WallTile[], x: number, z: number) => tiles.some((t) => t.covers(x, z) && t.inside(x, z))
const gap = (tiles: WallTile[], x: number, z: number) => tiles.reduce((d, t) => (t.covers(x, z) ? Math.min(d, t.gap(x, z)) : d), 1)

/** 막힌 자리에서 reach(m) 안의 가장 가까운 빈자리. 이미 비었으면 그대로, 없으면 null */
export const nearestFree = (tiles: WallTile[], x: number, z: number, reach: number, ok: (x: number, z: number) => boolean = () => true): Point | null => {
  const free = (px: number, pz: number) => !inside(tiles, px, pz) && gap(tiles, px, pz) >= BODY * SQUEEZE && ok(px, pz)
  if (free(x, z)) return [x, z]
  for (let r = RING; r <= reach; r += RING) {
    const n = Math.ceil((r * Math.PI * 2) / RING)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      if (free(x + Math.cos(a) * r, z + Math.sin(a) * r)) return [x + Math.cos(a) * r, z + Math.sin(a) * r]
    }
  }
  return null
}

/** from에서 to로 걸을 때 벽을 뚫지 않는 자리. 비스듬히 부딪히면 벽을 따라 미끄러진다. 벽 속에서 시작했으면 막지 않는다(부르는 쪽이 nearestFree로 옮긴다). */
export const slide = (tiles: WallTile[], from: Point, to: Point): Point => {
  if (!tiles.length || inside(tiles, ...from)) return to
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / PACE))
  const step: Point = [(to[0] - from[0]) / n, (to[1] - from[1]) / n]
  let at = from
  let room = gap(tiles, ...at)
  for (let i = 0; i < n; i++) {
    let next: Point = [at[0] + step[0], at[1] + step[1]]
    const list = tiles.filter((t) => t.covers(...next))
    // 모서리에서는 한 벽에서 밀려난 자리가 다른 벽에 닿는다. 몇 번 되풀이한다
    for (let k = 0; k < 4; k++) {
      const before = next
      for (const t of list) next = t.push(...next)
      if (Math.hypot(next[0] - before[0], next[1] - before[1]) < 1e-4) break
    }
    const left = gap(list, ...next)
    if (list.some((t) => t.blocks(at, next)) || (left < BODY * SQUEEZE && left < room)) break
    at = next
    room = left
  }
  return at
}
