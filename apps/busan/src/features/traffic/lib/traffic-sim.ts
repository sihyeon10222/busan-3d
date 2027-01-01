import { clampTilt } from './tilt'

/** 차로 그물 위의 차량 흐름. 그리기를 모르는 순수 계산이라 따로 시험한다. */
export interface LaneData {
  /** x, y, z 이어 붙임 */
  pts: Float32Array
  /** 점마다의 자유 속도(m/s). 굽은 곳 앞에서는 미리 줄어 있다 */
  speed: Float32Array
  /** 차로마다 점의 수 */
  count: Uint32Array
  /** 차로마다 평균 차 간격(m) */
  gap: Float32Array
  /** [차로, 거리, 위상 어긋남(초), 축 0|1] */
  stops: Float32Array
  /** [차로, 0 = 끝에서 나감 | 1 = 들머리로 들어옴, 상대 차로, 상대 차로의 거리] */
  links?: Float32Array
  /** 두 차로가 겹치는 구간. [차로, 시작, 끝, 상대 차로, 시작, 끝, 양보하는 쪽이면 1] */
  conflicts?: Float32Array
}

interface Lane {
  /** 첫 점의 번호 */
  at: number
  n: number
  s: Float32Array
  length: number
  gap: number
  stops: { s: number; offset: number; axis: number }[]
  box: [number, number, number, number]
  /** 끝에서 옮겨 탈 자리와, 차를 받아 오는 자리 */
  to: { lane: number; s: number } | null
  from: { lane: number; s: number } | null
  /** 중간에서 갈라져 나가는 차로들. 거리 순 */
  exits: { lane: number; s: number }[]
  /** 겹치는 구간. [시작, 끝, 상대 차로, 시작, 끝, 양보]를 시작 순으로 이어 붙임 */
  zones: Float32Array
}

/** 켜져 있는 차로 하나의 차들. 앞차가 0번이고, 자리 s는 앞 범퍼까지의 거리다. */
export interface LaneCars {
  lane: number
  n: number
  s: Float32Array
  v: Float32Array
  /** 자유 속도 배율 */
  temper: Float32Array
  kind: Uint8Array
  color: Uint8Array
  seg: Uint32Array
  /** 1 = 제동등 */
  brake: Uint8Array
  /** 다음에 살펴볼 갈림길의 번호와, 그리로 나가기로 했는지 */
  exit: Uint8Array
  leaving: Uint8Array
  /** 겹치는 구간 앞에서 기다린 시간(초). 음수면 그동안은 기다리지 않고 지나간다 */
  wait: Float32Array
  /** 사라진 정도(0~1) */
  fade: Float32Array
  /** 카메라 앞이나 차로 끝이라 감춘 몫(0~1). 그리는 쪽이 쓴다 */
  hide: Float32Array
  /** 정밀한 구역의 바닥에 맞추려고 더한 높이(m). 그리는 쪽이 쓴다 */
  lift: Float32Array
  /** 지난번에 그린 자리와 방위(x, y, z, yaw). 아직 그리지 않았으면 x가 NaN */
  shown: Float32Array
  /** 미뤄 둔 시간(먼 차로는 몇 프레임에 한 번 계산한다) */
  owed: number
  /** 차를 굴리는 구간(m). 카메라에서 먼 부분은 비워 둔다 */
  open: [number, number]
  /** 이 사이에 있는 차만 겹치는 구간에서 서로 양보한다. 멀리서는 겹쳐도 보이지 않는다 */
  near: [number, number]
}

export interface CarKind {
  length: number
  share: number
  /** 앞뒤 범퍼에서 가까운 바퀴축까지의 거리(m). 없으면 길이의 5분의 1 */
  overhang?: [number, number]
  /** 이보다 느린 길(m/s)에는 들어오지 않는다. 골목에 시내버스가 다니지 않게 한다 */
  minSpeed?: number
}

/** 신호 주기: 앞 축 초록 38초, 노랑 4초, 모두 빨강 3초, 뒤 축 같은 순서 */
export const CYCLE = 90
export const isRed = (t: number, offset: number, axis: number) => {
  const p = (((t + offset) % CYCLE) + CYCLE) % CYCLE
  const start = axis === 0 ? 0 : 45
  return p < start || p >= start + 38
}

const ACCEL = 1.7
const BRAKE = 2.4
const HEADWAY = 1.25
const STANDSTILL = 2
/** 정지선과 앞 범퍼 사이에 남기는 거리(m). STANDSTILL에 더해진다 */
const LINE_GAP = 0.3

/** 갈림길을 앞두고 나갈지 정하는 거리(m) */
const DECIDE = 70
/** 도는 차의 속도(m/s)와, 그 속도까지 미리 줄이는 감속 */
const TURN_SPEED = 5
const EASE = 1.5
/** 겹치는 구간을 내다보는 거리(m) */
const LOOK = 32
/** 이만큼(초) 기다린 차는 앞으로 나서고, 상대 차로의 다음 차가 그 차를 먼저 보낸다 */
const CLAIM = 5
/** 서로 물려 끝내 풀리지 않으면 이만큼 뒤에(초) 그냥 지나간다 */
const PATIENCE = 25
/** 이만큼(초) 꼼짝 못 한 차는 옅어지며 사라진다. 세 차로가 서로 물리면 저절로 풀리지 않아, 몇 분 뒤에는 도심 전체가 멈춘다 */
const GIVE_UP = 32
/** 사라지는 데 걸리는 시간(초) */
const VANISH = 0.5
/** 기울기를 재는 구간이 앞뒤 바퀴축을 지나 더 나가는 거리(m). 짧은 턱 하나에 차가 까딱이지 않는다 */
const TILT_REACH = 2.5

/** IDM: 앞차(또는 정지선)와의 간격으로 가속도를 정한다. */
export const idm = (v: number, v0: number, gap: number, closing: number) => {
  const want = STANDSTILL + Math.max(0, v * HEADWAY + (v * closing) / (2 * Math.sqrt(ACCEL * BRAKE)))
  return ACCEL * (1 - (v / v0) ** 4 - (want / Math.max(gap, 0.3)) ** 2)
}

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const KEYS = ['s', 'v', 'temper', 'kind', 'color', 'seg', 'brake', 'exit', 'leaving', 'wait', 'fade', 'hide', 'lift'] as const

export class TrafficSim {
  readonly lanes: Lane[] = []
  readonly active = new Map<number, LaneCars>()
  /** 신호 주기의 어디에서 시작할지(초). 0이면 서면 교차로가 막 비워진 때라 첫 화면의 길이 텅 비어 보인다 */
  time = 20
  /** 차 간격의 배율. 길 위에서 볼 때는 도심답게 빽빽하고, 하늘에서는 수를 줄여 계산을 아낀다 */
  spacing = 1
  private rnd = mulberry(20261001)
  private point = new Float32Array(3)

  constructor(
    readonly data: LaneData,
    readonly kinds: CarKind[],
    private colors = 256,
  ) {
    for (const k of kinds) k.overhang ??= [k.length * 0.2, k.length * 0.2]
    let at = 0
    for (let i = 0; i < data.count.length; i++) {
      const n = data.count[i]
      const s = new Float32Array(n)
      const box: Lane['box'] = [1e9, 1e9, -1e9, -1e9]
      for (let k = 0; k < n; k++) {
        const o = (at + k) * 3
        const [x, y, z] = [data.pts[o], data.pts[o + 1], data.pts[o + 2]]
        if (k) s[k] = s[k - 1] + Math.hypot(x - data.pts[o - 3], y - data.pts[o - 2], z - data.pts[o - 1])
        box[0] = Math.min(box[0], x)
        box[1] = Math.min(box[1], z)
        box[2] = Math.max(box[2], x)
        box[3] = Math.max(box[3], z)
      }
      this.lanes.push({ at, n, s, length: s[n - 1], gap: data.gap[i], stops: [], box, to: null, from: null, exits: [], zones: new Float32Array(0) })
      at += n
    }
    for (let i = 0; i < data.stops.length; i += 4)
      this.lanes[data.stops[i]].stops.push({ s: data.stops[i + 1], offset: data.stops[i + 2], axis: data.stops[i + 3] })
    for (const l of this.lanes) l.stops.sort((a, b) => a.s - b.s)
    this.connect(data.links ?? new Float32Array(0), data.conflicts ?? new Float32Array(0))
  }

  private connect(links: Float32Array, conflicts: Float32Array) {
    for (let i = 0; i < links.length; i += 4) {
      const [id, enters, lane, s] = links.subarray(i, i + 4)
      if (enters) {
        this.lanes[id].from = { lane, s }
        this.lanes[lane].exits.push({ lane: id, s })
      } else this.lanes[id].to = { lane, s }
    }
    for (const l of this.lanes) l.exits.sort((a, b) => a.s - b.s)
    // 자료가 차로, 시작 순으로 늘어서 있어 차로마다 이어진 구간을 잘라 내면 된다
    for (let i = 0; i < conflicts.length;) {
      const id = conflicts[i]
      let j = i
      while (j < conflicts.length && conflicts[j] === id) j += 7
      const z = new Float32Array(((j - i) / 7) * 6)
      for (let k = 0; k * 7 < j - i; k++) z.set(conflicts.subarray(i + k * 7 + 1, i + k * 7 + 7), k * 6)
      this.lanes[id].zones = z
      i = j
    }
  }

  /** 적은 차로를 통째로 켠다. */
  setActive(ids: Iterable<number>) {
    const want = new Set(ids)
    for (const id of this.active.keys()) if (!want.has(id)) this.active.delete(id)
    for (const id of want) if (!this.active.has(id)) this.active.set(id, this.populate(id, 0, this.lanes[id].length))
  }

  /**
   * 카메라가 (x, z)로 옮겨 갔다. reach(m) 안에 드는 부분만 차를 굴린다. 차로 하나가 9km까지 이어져 있어 통째로 굴리면 보이지 않는 차가 열에 아홉이다.
   * yields 안에서는 서로 양보하고, settle 안에서 새로 켜지는 차로는 신호 앞에 줄이 서도록 미리 흘려 둔다.
   */
  moveTo(x: number, z: number, reach: number, yields: number, settle: number) {
    const fresh: LaneCars[] = []
    const p = this.data.pts
    this.lanes.forEach((l, id) => {
      const away = Math.hypot(Math.max(l.box[0] - x, 0, x - l.box[2]), Math.max(l.box[1] - z, 0, z - l.box[3]))
      const open: [number, number] = [1e9, -1e9]
      const near: [number, number] = [1e9, -1e9]
      if (away < reach) {
        for (let k = 0; k < l.n; k++) {
          const o = (l.at + k) * 3
          const d = Math.hypot(p[o] - x, p[o + 2] - z)
          if (d < reach) {
            open[0] = Math.min(open[0], l.s[Math.max(0, k - 1)])
            open[1] = Math.max(open[1], l.s[Math.min(l.n - 1, k + 1)])
          }
          if (d < yields) {
            near[0] = Math.min(near[0], l.s[k] - 10)
            near[1] = Math.max(near[1], l.s[k] + 10)
          }
        }
      }
      if (open[1] - open[0] < 20) {
        this.active.delete(id)
        return
      }
      let c = this.active.get(id)
      if (!c || open[0] > c.open[1] || open[1] < c.open[0]) {
        c = this.populate(id, ...open)
        this.active.set(id, c)
        if (away < settle) fresh.push(c)
      } else this.slide(c, open)
      c.near = near
    })
    if (!fresh.length) return
    const now = this.time
    for (let t = 40; t > 0; t -= 0.25) {
      this.time = now - t
      for (const c of fresh) this.stepLane(c, 0.25)
    }
    this.time = now
  }

  /** 굴리는 구간을 옮긴다. 벗어난 차는 빼고 새로 드는 자리에는 차를 깐다. */
  private slide(c: LaneCars, open: [number, number]) {
    const l = this.lanes[c.lane]
    const [a, b] = c.open
    c.open = open
    while (c.n && c.s[c.n - 1] < open[0]) c.n--
    let gone = 0
    while (gone < c.n && c.s[gone] > open[1]) gone++
    if (gone) this.shift(c, -gone)
    if (open[1] > b + 5) {
      const add = this.scatter(l, open[1], b)
      const room = Math.min(add.length, c.s.length - 1 - c.n)
      this.shift(c, room)
      for (let i = 0; i < room; i++) this.newCar(c, i, add[i], this.speedAt(l, add[i]) * 0.8, this.speedAt(l, l.length / 2))
    }
    if (open[0] < a - 5) {
      const rear = c.n ? c.s[c.n - 1] - this.kinds[c.kind[c.n - 1]].length - 6 : a
      for (const s of this.scatter(l, Math.min(a, rear), open[0])) {
        if (c.n >= c.s.length - 1) break
        this.newCar(c, c.n, s, this.speedAt(l, s) * 0.8, this.speedAt(l, l.length / 2))
        c.n++
      }
    }
  }

  /** 앞에 n대가 들어갈 자리를 비운다. 음수면 앞의 n대를 뺀다. */
  private shift(c: LaneCars, n: number) {
    const from = Math.max(0, -n)
    const to = Math.max(0, n)
    for (const k of KEYS) c[k].copyWithin(to, from, c.n)
    c.shown.copyWithin(to * 4, from * 4, c.n * 4)
    c.n += n
  }

  /** hi에서 lo까지 차를 놓을 자리들. 가장 긴 차가 와도 겹치지 않게 띄운다 */
  private scatter(l: Lane, hi: number, lo: number) {
    const out: number[] = []
    for (let s = hi - this.rnd() * l.gap * this.spacing; s > lo + 4; s -= Math.max(18, l.gap * this.spacing * (0.35 + this.rnd() * 1.3))) out.push(s)
    return out
  }

  get cars() {
    let n = 0
    for (const c of this.active.values()) n += c.n
    return n
  }

  private newCar(c: LaneCars, i: number, s: number, v: number, limit: number) {
    let kind = 0
    // 길에 맞지 않는 차가 뽑히면 다시 뽑는다. 거듭 실패하면 첫 종류(승용차)로 둔다
    for (let tries = 0; tries < 4; tries++) {
      let r = this.rnd()
      kind = 0
      while (kind < this.kinds.length - 1 && (r -= this.kinds[kind].share) > 0) kind++
      if ((this.kinds[kind].minSpeed ?? 0) <= limit) break
      kind = 0
    }
    c.kind[i] = kind
    c.color[i] = Math.floor(this.rnd() * this.colors)
    c.temper[i] = 0.85 + this.rnd() * 0.3
    c.s[i] = s
    c.v[i] = v
    c.seg[i] = 0
    c.brake[i] = 0
    c.wait[i] = 0
    c.fade[i] = 0
    c.hide[i] = 0
    c.lift[i] = 0
    c.leaving[i] = 0
    c.exit[i] = this.nextExit(this.lanes[c.lane], s)
    c.shown[i * 4] = NaN
  }

  private nextExit(l: Lane, s: number) {
    let k = 0
    while (k < l.exits.length && l.exits[k].s < s + 25) k++
    return Math.min(255, k)
  }

  private populate(id: number, from: number, to: number): LaneCars {
    const l = this.lanes[id]
    const cap = Math.ceil(l.length / 5.5) + 6
    const c: LaneCars = {
      lane: id,
      n: 0,
      s: new Float32Array(cap),
      v: new Float32Array(cap),
      temper: new Float32Array(cap),
      kind: new Uint8Array(cap),
      color: new Uint8Array(cap),
      seg: new Uint32Array(cap),
      brake: new Uint8Array(cap),
      exit: new Uint8Array(cap),
      leaving: new Uint8Array(cap),
      wait: new Float32Array(cap),
      fade: new Float32Array(cap),
      hide: new Float32Array(cap),
      lift: new Float32Array(cap),
      shown: new Float32Array(cap * 4).fill(NaN),
      owed: 0,
      open: [from, to],
      near: [-1, l.length + 1],
    }
    const limit = this.speedAt(l, l.length / 2)
    let s = to - this.rnd() * l.gap * this.spacing
    while (s > from + 4 && c.n < cap - 1) {
      this.newCar(c, c.n, s, this.speedAt(l, s) * 0.8, limit)
      c.n++
      s -= Math.max(this.kinds[c.kind[c.n - 1]].length + 5, l.gap * this.spacing * (0.35 + this.rnd() * 1.3))
    }
    return c
  }

  /** 차로의 s(m)에서의 자유 속도 */
  private speedAt(l: Lane, s: number) {
    let lo = 0
    let hi = l.n - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (l.s[m] <= s) lo = m
      else hi = m
    }
    return this.data.speed[l.at + lo]
  }

  /** dt초를 흘린다. 먼 차로(slow)는 every 번에 한 번만 몰아서 계산한다. */
  step(dt: number, slow: (lane: number) => number, frame: number) {
    this.time += dt
    for (const c of this.active.values()) {
      const every = slow(c.lane)
      c.owed += dt
      if (every > 1 && (frame + c.lane) % every) continue
      let left = Math.min(c.owed, 0.6)
      c.owed = 0
      while (left > 1e-4) {
        const h = Math.min(left, 0.1)
        this.stepLane(c, h)
        left -= h
      }
    }
  }

  /**
   * 겹치는 구간에 상대 차로의 차가 있는지. 양보하는 쪽이면 곧 들어올 차도 본다.
   * clear = 내가 빠져나가는 데 걸리는 시간, waited = 내가 기다린 시간. 둘 다 오래 기다렸으면 더 기다린 쪽이 먼저 간다
   */
  private taken(other: LaneCars, b0: number, b1: number, yields: boolean, clear: number, waited: number) {
    // 구간을 이미 지난 차들은 이분으로 건너뛴다. 뒤 범퍼까지 지났는지는 가장 긴 차(17m)만큼 여유를 두고 하나씩 본다
    let lo = 0
    let hi = other.n
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (other.s[m] > b1 + 17) lo = m + 1
      else hi = m
    }
    for (let k = lo; k < other.n; k++) {
      const front = other.s[k]
      if (front - this.kinds[other.kind[k]].length > b1) continue
      if (front > b0) return true
      // 그 차로의 다음 차는 더 뒤에 있으니 첫 차만 보면 된다
      const v = other.v[k]
      // 내 차례라도 이미 멈출 수 없는 차는 보낸다
      if (waited > Math.max(CLAIM, other.wait[k])) return (v * v) / 8 > b0 - front
      if (other.wait[k] > CLAIM && b0 - front < 34) return true
      return yields && v > 0.8 && (b0 - front) / v < clear
    }
    return false
  }

  /** 방금 막힌 구간이 나란히 합쳐지는 긴 구간인지. 여기서는 끝까지 기다린다. 억지로 들어가면 두 줄이 포개진 채 함께 선다 */
  private merging = false

  /** 앞에 있는 겹치는 구간 가운데 지금 들어갈 수 없는 첫 구간까지의 거리. 없으면 큰 값. room = 앞차 뒤 범퍼의 자리 */
  private blockedAhead(l: Lane, c: LaneCars, i: number, room: number, roomV: number) {
    const z = l.zones
    const s = c.s[i]
    // 시작이 앞 범퍼보다 앞인 첫 구간을 이분으로 찾는다
    let lo = 0
    let hi = z.length / 6
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (z[m * 6] < s - 0.3) lo = m + 1
      else hi = m
    }
    const v = Math.max(3.5, c.v[i])
    const long = this.kinds[c.kind[i]].length
    // 잇달아 붙은 구간(여러 차로를 가로지를 때)은 한 덩이로 본다. 모두 비어야 들어가고, 이미 들어섰으면 멈추지 않고 빠져나간다
    let last = lo ? z[lo * 6 - 5] : -1e9
    let inside = last > s - long - 1
    let stop = 0
    for (let k = lo * 6; k < z.length; k += 6) {
      if (z[k] - last > long + 1.5) {
        if (z[k] - s > LOOK) break
        inside = false
        stop = z[k] - s
      } else if (last < s - long - 1) stop = z[k] - s
      last = Math.max(last, z[k + 1])
      const other = this.active.get(z[k + 2])
      if (!other?.n) continue
      this.merging = z[k + 1] - z[k] > 13
      // 건너편이 막혀 있으면 교차로 안에 서지 않고 그 앞에서 기다린다
      if (!inside && z[k + 1] - z[k] < 22 && roomV < 1.5 && room < z[k + 1] + long + 0.5) return stop
      const yields = !inside && z[k + 5] === 1
      if (this.taken(other, z[k + 3], z[k + 4], yields, (z[k + 1] - s + long) / v + 0.6, inside ? 1e9 : c.wait[i])) return inside ? Math.max(0, z[k] - s) : stop
    }
    return 1e9
  }

  private stepLane(c: LaneCars, dt: number) {
    const l = this.lanes[c.lane]
    let leadS = 1e9
    let leadV = 0
    // 맨 앞차는 옮겨 탈 차로에서 바로 앞에 있는 차를 따라간다
    const next = l.to ? this.active.get(l.to.lane) : undefined
    if (next) {
      for (let k = next.n - 1; k >= 0; k--) {
        const rear = next.s[k] - this.kinds[next.kind[k]].length
        if (next.s[k] < l.to!.s) continue
        leadS = l.length + rear - l.to!.s
        leadV = next.v[k]
        break
      }
    }
    for (let i = 0; i < c.n; i++) {
      const s = c.s[i]
      const v = c.v[i]
      let k = c.seg[i]
      while (k > 0 && l.s[k] > s) k--
      while (k < l.n - 2 && l.s[k + 1] <= s) k++
      c.seg[i] = k
      let v0 = this.data.speed[l.at + k] * c.temper[i]
      const out = l.exits[c.exit[i]]
      let turnGap = 1e9
      if (out) {
        const d = out.s - s
        if (!c.leaving[i] && d < DECIDE) {
          if (d > 25 && this.wanted(out.lane)) c.leaving[i] = 1
          else c.exit[i]++
        }
        if (c.leaving[i]) {
          v0 = Math.min(v0, Math.sqrt(TURN_SPEED ** 2 + 2 * EASE * Math.max(0, d)))
          // 들어갈 차로의 맨 뒤차가 아직 들머리에 있으면 그 뒤에 선다
          const to = this.active.get(out.lane)
          if (to?.n) turnGap = d + to.s[to.n - 1] - this.kinds[to.kind[to.n - 1]].length
        }
      }
      v0 = Math.max(2, v0)
      let a = idm(v, v0, leadS - s, v - leadV)
      if (turnGap < 60) a = Math.min(a, idm(v, v0, turnGap, v))
      for (const q of l.stops) {
        const d = q.s - LINE_GAP - s
        if (d < 0.5) continue
        if (d > 90) break
        // 멈출 수 없을 만큼 가까우면 그대로 지나간다
        if (isRed(this.time, q.offset, q.axis) && (v * v) / (2 * 4.5) < d) a = Math.min(a, idm(v, v0, d + STANDSTILL * 0.6, v))
        break
      }
      if (l.zones.length && s > c.near[0] && s < c.near[1]) {
        if (c.wait[i] < 0) c.wait[i] = Math.min(0, c.wait[i] + dt)
        else {
          const d = this.blockedAhead(l, c, i, leadS, leadV)
          if (d < 1e8 && (v * v) / (2 * 5) < d + 1) {
            a = Math.min(a, idm(v, v0, d + STANDSTILL * 0.7, v))
            if (v < 0.2) c.wait[i] += dt
            if (c.wait[i] > PATIENCE && !this.merging) c.wait[i] = -5
          } else if (v > 3) c.wait[i] = 0 // 빈틈이 난 순간에 순서를 잃으면 출발하기 전에 다시 막힌다
        }
      }
      const nv = Math.max(0, v + Math.max(-7, a) * dt)
      // 멈춰 선 차는 브레이크를 밟고 있고, 출발하면 끈다
      if (a < -0.75 || (nv < 0.15 && a < 0.3)) c.brake[i] = 1
      else if (a > -0.15) c.brake[i] = 0
      c.v[i] = nv
      c.s[i] = Math.max(s, Math.min(s + ((v + nv) / 2) * dt, leadS - 0.5))
      leadS = c.s[i] - this.kinds[c.kind[i]].length
      leadV = nv
    }
    this.handOver(l, c, dt)
  }

  /** 갈라져 나가는 차로에 차가 모자라는지. 원래 정한 차 간격을 채울 만큼만 보낸다 */
  private wanted(lane: number) {
    const c = this.active.get(lane)
    if (!c) return false
    const last = c.n ? c.s[c.n - 1] - this.kinds[c.kind[c.n - 1]].length : 1e9
    return c.n < c.s.length - 1 && last + DECIDE > this.lanes[lane].gap * this.spacing * (0.7 + 0.6 * this.rnd())
  }

  /** 끝까지 간 차를 다음 차로로 넘기고, 갈림길에 닿은 차를 내보내고, 들머리가 비면 새 차를 들인다. */
  private handOver(l: Lane, c: LaneCars, dt: number) {
    for (let i = c.n - 1; i >= 0; i--) {
      if (c.wait[i] < GIVE_UP && !c.fade[i]) continue
      c.fade[i] += dt / VANISH
      if (c.fade[i] >= 1) this.remove(c, i)
    }
    const ends = c.open[1] > l.length - 1
    if (c.n && c.s[0] > c.open[1] - 0.5) {
      const to = ends && l.to ? this.active.get(l.to.lane) : undefined
      if (!to) this.remove(c, 0)
      else if (this.fits(to, l.to!.s, c.kind[0])) {
        this.insert(to, c, 0, l.to!.s)
        this.remove(c, 0)
      } else {
        // 자리가 날 때까지 끝에서 기다린다. 그대로 넘기면 두 대가 포개진 채 줄에 끼인다
        c.s[0] = c.open[1] - 0.5
        c.v[0] = 0
        c.wait[0] = Math.max(0, c.wait[0]) + dt
      }
    }
    if (l.exits.length) {
      for (let i = 0; i < c.n; i++) {
        const out = c.leaving[i] ? l.exits[c.exit[i]] : undefined
        if (!out || c.s[i] < out.s) continue
        const to = this.active.get(out.lane)
        if (to && this.fits(to, c.s[i] - out.s, c.kind[i])) {
          this.insert(to, c, i, c.s[i] - out.s)
          this.remove(c, i--)
        } else {
          c.leaving[i] = 0
          c.exit[i]++
        }
      }
    }
    const entry = c.open[0]
    if (l.from && entry < 1 && this.active.has(l.from.lane)) return
    const last = c.n ? c.s[c.n - 1] - this.kinds[c.kind[c.n - 1]].length : 1e9
    // 처음 깔 때보다 성기게 들인다. 같은 간격으로 계속 들이면 신호 용량을 넘어 줄이 끝없이 길어진다
    if (last > entry + l.gap * this.spacing * 1.35 && c.n < c.s.length - 1 && this.rnd() < dt * 1.2 && (entry > 1 || this.clearStart(l))) {
      this.newCar(c, c.n, entry + 0.5, Math.min(c.n ? c.v[c.n - 1] : 99, this.speedAt(l, entry) * 0.8), this.speedAt(l, l.length / 2))
      // 빈 길에 툭 나타나지 않게 감춘 채로 들인다
      c.hide[c.n] = 1
      c.n++
    }
  }

  /** 다른 차로 위에서 시작하는 들머리에 지금 지나가는 차가 없는지 */
  private clearStart(l: Lane) {
    const z = l.zones
    for (let k = 0; k < z.length && z[k] < 14; k += 6) {
      const other = this.active.get(z[k + 2])
      if (other?.n && this.taken(other, z[k + 3] - 8, z[k + 4], true, 2.5, 0)) return false
    }
    return true
  }

  private remove(c: LaneCars, i: number) {
    for (const k of KEYS) c[k].copyWithin(i, i + 1, c.n)
    c.shown.copyWithin(i * 4, (i + 1) * 4, c.n * 4)
    c.n--
  }

  /** kind의 차가 앞 범퍼를 s에 두고 들어갈 자리가 있는지 */
  private fits(to: LaneCars, s: number, kind: number) {
    if (to.n >= to.s.length - 1) return false
    let k = to.n
    while (k > 0 && to.s[k - 1] < s) k--
    if (k > 0 && to.s[k - 1] - this.kinds[to.kind[k - 1]].length < s + 0.4) return false
    return k >= to.n || to.s[k] < s - this.kinds[kind].length - 0.4
  }

  /** 다른 차로의 i번째 차를 to의 s 자리에 끼워 넣는다. */
  private insert(to: LaneCars, c: LaneCars, i: number, s: number) {
    let k = to.n
    while (k > 0 && to.s[k - 1] < s) k--
    for (const q of KEYS) {
      to[q].copyWithin(k + 1, k, to.n)
      to[q][k] = c[q][i]
    }
    to.shown.copyWithin((k + 1) * 4, k * 4, to.n * 4)
    to.shown.set(c.shown.subarray(i * 4, i * 4 + 4), k * 4)
    to.s[k] = s
    to.seg[k] = 0
    to.wait[k] = 0
    to.leaving[k] = 0
    to.exit[k] = this.nextExit(this.lanes[to.lane], s)
    to.n++
  }

  /** 차로를 따라 s만큼 간 자리. 양 끝 밖으로는 끝 토막을 곧게 늘인다. 반환: 그 토막의 번호 */
  private along(l: Lane, s: number, hint: number, out: Float32Array) {
    let k = Math.min(hint, l.n - 2)
    while (k > 0 && l.s[k] > s) k--
    while (k < l.n - 2 && l.s[k + 1] < s) k++
    const o = (l.at + k) * 3
    const p = this.data.pts
    const t = (s - l.s[k]) / Math.max(1e-3, l.s[k + 1] - l.s[k])
    out[0] = p[o] + (p[o + 3] - p[o]) * t
    out[1] = p[o + 1] + (p[o + 4] - p[o + 1]) * t
    out[2] = p[o + 2] + (p[o + 5] - p[o + 2]) * t
    return k
  }

  /**
   * i번째 차의 가운데 자리와 방향. out = x, y, z, 방위(라디안), 기울기.
   * 앞뒤 바퀴축을 차로에 올려놓으므로, 긴 버스도 모퉁이에서 옆으로 미끄러지지 않는다.
   * 앞뒤 기울기는 바퀴축보다 조금 더 긴 구간에서 재고 12도에서 자른다.
   */
  place(c: LaneCars, i: number, out: Float32Array) {
    const l = this.lanes[c.lane]
    const kind = this.kinds[c.kind[i]]
    const a = kind.overhang![0]
    const b = kind.overhang![1]
    const s = c.s[i]
    const p = this.point
    const k = (c.seg[i] = this.along(l, s - a, c.seg[i], p))
    const x = p[0]
    const y = p[1]
    const z = p[2]
    this.along(l, s - kind.length + b, k, p)
    const base = kind.length - a - b
    const t = (kind.length / 2 - a) / base
    out[0] = x + (p[0] - x) * t
    out[1] = y + (p[1] - y) * t
    out[2] = z + (p[2] - z) * t
    out[3] = Math.atan2(p[2] - z, x - p[0])
    this.along(l, s - a + TILT_REACH, c.seg[i], p)
    const ahead = p[1]
    this.along(l, s - kind.length + b - TILT_REACH, k, p)
    out[4] = clampTilt(Math.atan2(ahead - p[1], base + TILT_REACH * 2))
  }

  /** 멀리 있어 몇 화소뿐인 차의 자리. 가운데 한 점과 그 토막의 방향만 쓴다. */
  placeRoughly(c: LaneCars, i: number, out: Float32Array) {
    const l = this.lanes[c.lane]
    const k = (c.seg[i] = this.along(l, c.s[i] - this.kinds[c.kind[i]].length / 2, c.seg[i], out))
    const o = (l.at + k) * 3
    const p = this.data.pts
    out[3] = Math.atan2(p[o + 2] - p[o + 5], p[o + 3] - p[o])
    out[4] = 0
  }

  /** 앞 범퍼에서 길을 따라 d(m) 앞의 높이 */
  heightAhead(c: LaneCars, i: number, d: number) {
    this.along(this.lanes[c.lane], c.s[i] + d, c.seg[i], this.point)
    return this.point[1]
  }

  /** 앞바퀴를 꺾는 각(라디안). 조금 앞의 길 방향과 차 방향의 차이다. */
  steer(c: LaneCars, i: number, yaw: number) {
    const l = this.lanes[c.lane]
    const p = this.point
    const s = c.s[i] - this.kinds[c.kind[i]].overhang![0]
    this.along(l, s - 0.6, c.seg[i], p)
    const [x, , z] = p
    this.along(l, s + 2.2, c.seg[i], p)
    let d = Math.atan2(z - p[2], p[0] - x) - yaw
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI
    return Math.max(-0.6, Math.min(0.6, d))
  }
}
