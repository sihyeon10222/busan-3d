import { Vector3 } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'

/** 사람의 반지름과 눈높이(m) */
const BODY = 0.32
export const EYE = 1.62
const CELL = 8
/** 한 걸음에 오를 수 있는 턱(m) */
const STEP = 0.65
/** 구역 경계에서 이만큼(m) 안쪽까지만 걷는다. 경계 밖은 도시의 성긴 땅과 상자 건물이라, 눈높이로 넘어가면 세계가 바뀌어 보인다 */
const EDGE = 6
/** 걸음의 시작이 앞 걸음의 끝에서 이보다(m) 멀면 다른 자리에서 새로 걷기 시작한 것이다 */
const APART = 1.5

/** 구역의 바닥 높이와 벽. scripts/web/zone_walk.py의 자료를 쓴다. 좌표는 three 세계 좌표(북이 -z). */
export class WalkMap {
  private z: Uint16Array
  private free: Uint8Array
  private walls: Float32Array
  private hash = new Map<number, number[]>()
  private nx: number
  private ny: number
  private x0: number
  private y0: number
  private last: Vector3 | null = null
  /** 구역 밖에서 걷기 시작한 사람. 들어왔다 나가도 막지 않는다 */
  private roams = false

  /** outline: 구역 경계의 꼭짓점(동, 북). 없으면 가장자리에서 막지 않는다 */
  constructor(
    c: Container,
    posts: { x: number; z: number; r: number }[] = [],
    private outline: [number, number][] = [],
  ) {
    ;[this.nx, this.ny] = c.head.size as [number, number]
    ;[this.x0, this.y0] = c.head.origin as [number, number]
    this.z = c.data.z as Uint16Array
    this.free = c.data.free as Uint8Array
    this.walls = c.data.walls as Float32Array
    // 몸이 옆 칸에 있어도 닿으므로 1m 넓게 넣는다. 선분은 어느 방향으로든 놓이니 먼저 작은 쪽과 큰 쪽을 가린다
    const put = (x0: number, y0: number, x1: number, y1: number, id: number) => {
      for (let i = Math.floor((Math.min(x0, x1) - 1) / CELL); i <= Math.floor((Math.max(x0, x1) + 1) / CELL); i++)
        for (let j = Math.floor((Math.min(y0, y1) - 1) / CELL); j <= Math.floor((Math.max(y0, y1) + 1) / CELL); j++) {
          const k = i * 65536 + j
          const a = this.hash.get(k)
          if (a) a.push(id)
          else this.hash.set(k, [id])
        }
    }
    for (let i = 0; i < this.walls.length / 4; i++) {
      const [a, b, d, e] = this.walls.subarray(i * 4, i * 4 + 4)
      put(a, b, d, e, i)
    }
    // 가로수와 전신주는 음수 번호의 원
    this.posts = posts
    posts.forEach((p, i) => put(p.x - p.r, -p.z - p.r, p.x + p.r, -p.z + p.r, -i - 1))
  }

  private posts: { x: number; z: number; r: number }[]

  private inside(u: number, v: number) {
    return u >= 0 && v >= 0 && u < this.nx - 1 && v < this.ny - 1
  }

  /** 바닥 높이(m). 구역 밖이거나 바닥이 없으면 null. */
  height(x: number, z: number): number | null {
    const u = x - this.x0
    const v = -z - this.y0
    if (!this.inside(u, v)) return null
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = u - i
    const b = v - j
    const at = (p: number, q: number) => this.z[q * this.nx + p] / 100 - 20
    if (!this.stands(i, j)) return null
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  }

  /** 1m 칸의 네 모서리 가운데 하나라도 디딜 수 있는지. 벽에 붙어 걸을 때 한쪽 모서리는 건물 속이다. */
  private stands(i: number, j: number) {
    const k = j * this.nx + i
    return (this.free[k] | this.free[k + 1] | this.free[k + this.nx] | this.free[k + this.nx + 1]) === 1
  }

  /** 물이나 건물 속이 아니라 설 수 있는 자리인지. 구역 밖은 막지 않는다(격자는 네모라 들쭉날쭉한 경계 밖의 빈칸도 담고 있다). */
  private open(x: number, z: number) {
    const u = x - this.x0
    const v = -z - this.y0
    return !this.inside(u, v) || this.stands(Math.floor(u), Math.floor(v)) || (this.outline.length > 0 && this.border(x, -z).depth < 0)
  }

  /** 디딜 수 없는 자리에서 reach(m) 안의 가장 가까운 디딜 곳. 없으면 null */
  private nearest(x: number, z: number, reach: number): Vector3 | null {
    for (let r = 0.5; r <= reach; r += 0.5)
      for (let k = 0; k < Math.ceil(r * 8); k++) {
        const a = (k / Math.ceil(r * 8)) * Math.PI * 2
        const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r]
        const y = this.height(px, pz)
        if (y !== null) return new Vector3(px, y + EYE, pz)
      }
    return null
  }

  /** (x, y 북쪽)에서 가장 가까운 경계의 점과 그 거리. 안쪽이면 +, 밖이면 - */
  private border(x: number, y: number) {
    let [cx, cy, best] = [x, y, Infinity]
    let inner = false
    const p = this.outline
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [ax, ay] = p[j]
      const [bx, by] = p[i]
      if (ay > y !== by > y && x < ((ax - bx) * (y - by)) / (ay - by) + bx) inner = !inner
      const [qx, qy] = nearestOn(ax, ay, bx, by, x, y)
      const d = Math.hypot(x - qx, y - qy)
      if (d < best) [cx, cy, best] = [qx, qy, d]
    }
    return { x: cx, y: cy, depth: inner ? best : -best }
  }

  /** 경계에서 keep(m)보다 바깥이면 그만큼 안으로 밀어 넣은 자리. 두 변이 만나는 모서리에서는 번갈아 민다. */
  private hold(x: number, y: number, keep: number): [number, number] {
    for (let k = 0; k < 6; k++) {
      const b = this.border(x, y)
      if (b.depth >= keep) break
      const d = Math.abs(b.depth)
      if (d < 1e-6) break
      const s = (keep / d) * Math.sign(b.depth)
      ;[x, y] = [b.x + (x - b.x) * s, b.y + (y - b.y) * s]
    }
    return [x, y]
  }

  /** 벽과 기둥에 몸이 닿으면 닿지 않을 만큼 밀어낸 자리 */
  private clear(px: number, py: number): [number, number] {
    for (let pass = 0; pass < 3; pass++) {
      let hit = false
      for (const id of new Set(this.hash.get(Math.floor(px / CELL) * 65536 + Math.floor(py / CELL)))) {
        let cx: number
        let cy: number
        let r = BODY
        if (id >= 0) {
          const [ax, ay, bx, by] = this.walls.subarray(id * 4, id * 4 + 4)
          ;[cx, cy] = nearestOn(ax, ay, bx, by, px, py)
        } else {
          const p = this.posts[-id - 1]
          cx = p.x
          cy = -p.z
          r += p.r
        }
        const d = Math.hypot(px - cx, py - cy)
        if (d >= r || d < 1e-6) continue
        px = cx + ((px - cx) / d) * r
        py = cy + ((py - cy) / d) * r
        hit = true
      }
      if (!hit) break
    }
    return [px, py]
  }

  /** from에서 to로 걸을 때 벽과 기둥, 구역의 가장자리에 막히지 않는 자리. 높이는 바닥 + 눈높이로 맞춘다. */
  walk(from: Vector3, to: Vector3): Vector3 {
    const fresh = !this.last || Math.hypot(from.x - this.last.x, from.z - this.last.z) > APART
    if (fresh) this.roams = this.border(from.x, -from.z).depth <= 0
    const p = this.advance(from, to)
    this.last = p.clone()
    return p
  }

  private advance(from: Vector3, to: Vector3): Vector3 {
    // 벼랑이나 허공의 화각에서 걷기를 켜면 디딜 데가 없어 제자리에 갇힌다. 가까운 길로 옮긴다
    if (!this.open(from.x, from.z)) {
      const p = this.nearest(from.x, from.z, 30)
      if (p) return p
    }
    // 가장자리 띠 안에서 시작한 사람은 선 자리보다 더 나가지만 않게 한다
    const keep = this.roams ? -Infinity : Math.min(EDGE, this.border(from.x, -from.z).depth)
    // 빨리 걸어 벽을 뚫지 않게 몸 반지름보다 짧은 걸음으로 나눈다
    const n = Math.min(400, Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / (BODY * 0.8))))
    let x = from.x
    let y = -from.z
    const sx = (to.x - from.x) / n
    const sy = -(to.z - from.z) / n
    for (let s = 0; s < n; s++) {
      ;[x, y] = this.clear(x + sx, y + sy)
      if (keep > 0) [x, y] = this.hold(x, y, keep)
    }
    const before = this.height(from.x, from.z)
    const ground = this.height(x, -y)
    const stay = new Vector3(from.x, (before ?? from.y - EYE) + EYE, from.z)
    if (!this.open(x, -y) || (before !== null && ground !== null && ground - before > STEP)) return stay
    if (keep > 0) {
      // 벽과 가장자리 사이에 끼면 서로 밀어 조금씩 새어 나가거나 벽 속으로 들어간다. 그럴 때는 제자리에 선다
      const [wx, wy] = this.clear(x, y)
      if (this.border(x, y).depth < keep - 1e-6 || Math.hypot(wx - x, wy - y) > 0.05) return stay
    }
    return new Vector3(x, ground === null ? to.y : ground + EYE, -y)
  }
}

/** 선분 a-b에서 (x, y)에 가장 가까운 점 */
const nearestOn = (ax: number, ay: number, bx: number, by: number, x: number, y: number): [number, number] => {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / Math.max(dx * dx + dy * dy, 1e-9)))
  return [ax + dx * t, ay + dy * t]
}
