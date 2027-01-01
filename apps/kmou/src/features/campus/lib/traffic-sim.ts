/** 캠퍼스와 둘레의 찻길을 도는 차들의 흐름. 그리기를 모르는 순수 계산이라 따로 시험한다. 좌표는 three의 x, z */

export interface Lane {
  /** x, z를 이어 붙인 점들 */
  pts: ArrayLike<number>
  /** 점마다의 높이. 없으면 0 */
  high?: ArrayLike<number>
  /** 자유 속도(m/s) */
  speed: number
  /** 끝에서 갈 수 있는 차로 */
  next: number[]
}

/** 두 차로가 스치는 구간: 차로, 시작, 끝(m), 상대 차로, 시작, 끝. 한 번에 한쪽만 들어간다 */
export type Zone = number[]

/** 차가 아닌 것(버스, 걷는 사람)이 차지한 자리. 동그라미 몇 개로 본다: x, z, 반지름 */
export interface Obstacle {
  body: number[][]
  /** 곧 지나갈 자리. 이미 걸쳐 있는 차는 비켜 주려고 그대로 지나간다 */
  soon?: number[][]
}

export interface Car {
  kind: number
  length: number
  lane: number
  /** 앞 범퍼의 자리: 차로의 처음에서 잰 거리(m) */
  s: number
  v: number
  /** 자유 속도의 배율. 운전하는 사람마다 다르다 */
  temper: number
  /** 지나온 차로(가까운 것부터)와 앞으로 갈 차로 */
  past: number[]
  ahead: number[]
  /** 지금까지 달린 거리(m) */
  run: number
  /** 맡은 구간과, 뒤 범퍼까지 빠져나올 때의 달린 거리 */
  held: { id: number; until: number }[]
  /** 구간 앞에서 기다린 시간(초) */
  wait: number
  /** 서 있은 시간(초) */
  still: number
  /** 정해진 길을 도는 차(버스). 없으면 갈림길마다 아무 데로나 간다 */
  route?: Route
  /** 폭의 반(m). 없으면 승용차 */
  half?: number
  braking: boolean
}

/** 버스가 도는 고리: 차로의 차례, 지금 차로의 자리, 정류장(차례에서의 자리와 앞 범퍼가 설 곳), 다음 정류장과 거기서 더 서 있을 시간(초) */
export interface Route {
  lanes: number[]
  i: number
  stops: { i: number; s: number }[]
  next: number
  left: number
}

interface Track {
  pts: Float32Array
  high: ArrayLike<number>
  /** 점마다의 거리와, 굽은 정도를 센 속도 상한 */
  at: Float32Array
  limit: Float32Array
  speed: number
  length: number
  zones: { from: number; to: number; id: number; side: 0 | 1 }[]
}

/** 차 폭의 반(m). 동그라미 셋이 차 하나다 */
const HALF = 0.95
const ACCEL = 1.6
const BRAKE = 2.2
/** 멈춰 섰을 때 앞차와의 간격과, 달릴 때 더 두는 시간(초) */
const GAP = 1.9
const HEADWAY = 1.25
/** 굽은 길에서 견디는 옆 가속(m/s²) */
const LATERAL = 1.9
/** 다음 구간 뒤에 설 자리가 나기를 기다리는 시간(초). 고리 모양 길이 꽉 차면 모두가 서로의 자리를 기다리므로, 이만큼 기다렸으면 빈 구간에 들어선다 */
const PATIENCE = 9
/** 회전 교차로 안에 함께 들어갈 수 있는 차의 수. 짧은 호 넷이 다 차면 모두가 서로의 자리를 기다리며 영영 선다 */
const IN_RING = 2
/** 버스가 정류장에 서 있는 시간(초) */
export const STAND = 14
/** 앞을 살피는 거리(m) */
const LOOK = 42

export const makeRandom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export class TrafficSim {
  readonly cars: Car[] = []
  obstacles: Obstacle[] = []
  private tracks: Track[]
  /** 구간마다 들어가 있는 차. [첫째 차로 쪽, 둘째 차로 쪽] */
  private holders: [Set<Car>, Set<Car>][]
  /** 오래 기다린 차가 맡아 둔 구간. 반대쪽 차가 줄지어 끼어들지 못하게 한다 */
  private claims: (Car | null)[]
  /** 차로마다 걸쳐 있는 차: 앞 범퍼와 뒤 범퍼의 자리 */
  private on: { car: Car; front: number; rear: number }[][]

  /** 회전 교차로마다: 그 안의 차로와, 들어갔거나 들어가기로 한 차(값 = 이미 들어갔는지) */
  private rings: { lanes: Set<number>; zones: Set<number>; cars: Map<Car, boolean>; queue: Car[] }[]

  constructor(
    private lanes: Lane[],
    zones: Zone[],
    private random: () => number = makeRandom(7),
    rings: number[][] = [],
  ) {
    this.rings = rings.map((l) => {
      const inside = new Set(l)
      return { lanes: inside, zones: new Set(zones.flatMap((z, id) => (inside.has(z[0]) || inside.has(z[3]) ? [id] : []))), cars: new Map(), queue: [] }
    })
    this.tracks = lanes.map((l) => {
      const n = l.pts.length / 2
      const pts = Float32Array.from(l.pts)
      const at = new Float32Array(n)
      for (let i = 1; i < n; i++) at[i] = at[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1])
      const limit = new Float32Array(n).fill(l.speed)
      for (let i = 1; i < n - 1; i++) {
        const a = Math.atan2(pts[i * 2 + 1] - pts[i * 2 - 1], pts[i * 2] - pts[i * 2 - 2])
        const b = Math.atan2(pts[i * 2 + 3] - pts[i * 2 + 1], pts[i * 2 + 2] - pts[i * 2])
        const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
        // 곧은 구간에는 점이 드물다. 굽은 정도는 가까운 몇 m만으로 센다
        const radius = (Math.min(4, at[i + 1] - at[i]) + Math.min(4, at[i] - at[i - 1])) / 2 / Math.max(1e-4, turn)
        limit[i] = Math.min(l.speed, Math.max(1.8, Math.sqrt(LATERAL * radius)))
      }
      return { pts, high: l.high ?? new Float32Array(n), at, limit, speed: l.speed, length: at[n - 1], zones: [] }
    })
    zones.forEach(([a, a0, a1, b, b0, b1], id) => {
      this.tracks[a].zones.push({ from: a0, to: a1, id, side: 0 })
      this.tracks[b].zones.push({ from: b0, to: b1, id, side: 1 })
    })
    for (const t of this.tracks) t.zones.sort((p, q) => p.from - q.from)
    this.holders = zones.map(() => [new Set(), new Set()])
    this.claims = zones.map(() => null)
    this.on = lanes.map(() => [])
  }

  /** 차 한 대를 빈 차로에 놓는다. 자리가 없으면 null */
  add(kind: number, length: number): Car | null {
    for (let tries = 0; tries < 60; tries++) {
      const lane = Math.floor(this.random() * this.tracks.length)
      const t = this.tracks[lane]
      // 구간에 걸치거나 바로 앞에 두고 시작하지 않는다
      if (t.length < length + 14) continue
      const s = length + 2 + this.random() * (t.length - length - 4)
      if (t.zones.some((z) => z.from < s + 9 && z.to > s - length - 1)) continue
      if (this.cars.some((c) => c.lane === lane && Math.abs(c.s - s) < 14)) continue
      const p = [0, 0]
      this.point(t, s - length / 2, p)
      if (this.cars.some((c) => this.circles(c).some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < length + 3))) continue
      if (this.obstacles.some((o) => o.body.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < q[2] + length + 3))) continue
      const car: Car = {
        kind,
        length,
        lane,
        s,
        v: 0,
        temper: 0.88 + this.random() * 0.24,
        past: [],
        ahead: [],
        run: 0,
        held: [],
        wait: 0,
        still: 0,
        braking: false,
      }
      this.cars.push(car)
      return car
    }
    return null
  }

  /** 정해진 고리를 도는 버스를 첫 정류장에 세운다. 다른 차보다 먼저 놓는다 */
  addBus(length: number, half: number, lanes: number[], stops: { i: number; s: number }[], left: number): Car {
    const n = lanes.length
    const [{ i, s }] = stops
    const past = Array.from({ length: Math.min(10, n - 1) }, (_, k) => lanes[(i - 1 - k + n) % n])
    const car: Car = {
      kind: -1,
      length,
      half,
      lane: lanes[i],
      s,
      v: 0,
      temper: 0.92,
      past,
      ahead: [],
      run: 0,
      held: [],
      wait: 0,
      still: 0,
      braking: true,
      route: { lanes, i, stops, next: 0, left },
    }
    this.cars.push(car)
    return car
  }

  remove(car: Car) {
    this.release(car, Infinity)
    for (const r of this.rings) {
      r.cars.delete(car)
      r.queue = r.queue.filter((q) => q !== car)
    }
    // 맡아 둔 구간을 남기고 사라지면 그 구간을 아무도 지나지 못한다
    this.claims.forEach((c, i) => c === car && (this.claims[i] = null))
    this.cars.splice(this.cars.indexOf(car), 1)
  }

  step(dt: number) {
    const n = Math.max(1, Math.ceil(dt / 0.05))
    for (let i = 0; i < n; i++) this.tick(dt / n)
  }

  /** 앞 범퍼에서 d만큼 앞(음수면 뒤)의 자리: x, z, 높이 */
  place(car: Car, d: number, out: number[]) {
    let s = car.s + d
    let lane = car.lane
    let k = 0
    while (s > this.tracks[lane].length && k < car.ahead.length) {
      s -= this.tracks[lane].length
      lane = car.ahead[k++]
    }
    k = 0
    while (s < 0 && k < car.past.length) {
      lane = car.past[k++]
      s += this.tracks[lane].length
    }
    this.point(this.tracks[lane], s, out)
  }

  /** 차가 차지한 자리를 동그라미 셋으로 */
  circles(car: Car): number[][] {
    const r = car.half ?? HALF
    const n = Math.max(3, Math.ceil(car.length / (r * 2.2)))
    return Array.from({ length: n }, (_, k) => {
      const p = [0, 0]
      this.place(car, -(r + ((car.length - 2 * r) * k) / (n - 1)), p)
      p[2] = r
      return p
    })
  }

  private point(t: Track, s: number, out: number[]) {
    let lo = 0
    let hi = t.at.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (t.at[m] <= s) lo = m
      else hi = m
    }
    // 끝을 넘는 자리는 마지막 선분을 늘려서 구한다
    const f = (s - t.at[lo]) / (t.at[hi] - t.at[lo] || 1)
    out[0] = t.pts[lo * 2] + (t.pts[hi * 2] - t.pts[lo * 2]) * f
    out[1] = t.pts[lo * 2 + 1] + (t.pts[hi * 2 + 1] - t.pts[lo * 2 + 1]) * f
    out[2] = t.high[lo] + (t.high[hi] - t.high[lo]) * f
  }

  private speedAt(t: Track, s: number) {
    let i = 1
    while (i < t.at.length - 1 && t.at[i] < s) i++
    // 굽은 점에서 멀어질수록 빨라질 수 있다
    const near = (k: number) => Math.sqrt(t.limit[k] ** 2 + 2.4 * Math.abs(t.at[k] - s))
    return Math.min(t.speed, near(i), near(i - 1))
  }

  /** run만큼 달렸을 때 다 빠져나온 구간을 내준다 */
  private release(car: Car, run: number) {
    car.held = car.held.filter(({ id, until }) => {
      if (until > run) return true
      if (car.held.some((h) => h.id === id && h.until > run)) return false
      this.holders[id][0].delete(car)
      this.holders[id][1].delete(car)
      return false
    })
  }

  private tick(dt: number) {
    for (const l of this.on) l.length = 0
    for (const c of this.cars) {
      let front = c.s
      this.on[c.lane].push({ car: c, front, rear: front - c.length })
      for (const p of c.past) {
        front += this.tracks[p].length
        if (front - c.length > this.tracks[p].length) break
        this.on[p].push({ car: c, front, rear: front - c.length })
      }
    }
    for (const c of this.cars) c.v = this.drive(c, dt)
    for (const c of this.cars) this.advance(c, dt)
  }

  /** 앞을 살펴 이번 걸음의 속도를 정한다 */
  private drive(c: Car, dt: number) {
    const reach = Math.max(18, Math.min(LOOK, 12 + c.v * 3.4))
    let far = this.tracks[c.lane].length - c.s
    for (const l of c.ahead) far += this.tracks[l].length
    // 이어진 구간들을 한꺼번에 맡으려면 살피는 거리보다 더 앞까지 알아야 한다
    const known = reach + 45
    while (far < known) {
      const from = c.ahead.length ? c.ahead[c.ahead.length - 1] : c.lane
      const next = this.lanes[from].next
      const pick = c.route ? c.route.lanes[(c.route.i + c.ahead.length + 1) % c.route.lanes.length] : next[Math.floor(this.random() * next.length)]
      c.ahead.push(pick)
      far += this.tracks[pick].length
    }
    let limit = Infinity
    /** 앞차의 뒤 범퍼까지와 그 차의 속도 */
    let gap = Infinity
    let lead = 0
    let before: Car | null = null
    /** 들어갈 수 없는 구간이나 장애물까지 */
    let stop = Infinity
    const zones: { from: number; to: number; id: number; side: 0 | 1 }[] = []
    let base = -c.s
    let lane = c.lane
    for (let k = -1; base < known && k < c.ahead.length; k++) {
      if (k >= 0) lane = c.ahead[k]
      const t = this.tracks[lane]
      for (let d = Math.max(0, base); d < Math.min(reach, base + t.length); d += 2) {
        const v = this.speedAt(t, d - base) * c.temper
        limit = Math.min(limit, Math.sqrt(v * v + 2 * 1.5 * d))
      }
      for (const o of this.on[lane]) {
        if (o.car === c) continue
        const d = base + o.rear
        // 뒤 범퍼가 내 뒤에 있어도 앞 범퍼가 앞서 있으면 앞차다(갈라진 길에서 걸친 차)
        if (base + o.front <= 0 && !(base + o.front === 0 && this.cars.indexOf(o.car) < this.cars.indexOf(c))) continue
        if (d < gap) {
          gap = d
          lead = o.car.v
          before = o.car
        }
      }
      for (const z of t.zones) if (base + z.to > 0) zones.push({ from: base + z.from, to: base + z.to, id: z.id, side: z.side })
      base += t.length
    }
    const line = this.ringLine(c, zones, before, gap)
    stop = Math.min(stop, line)
    // 고리 앞에서 기다리는 동안에는 그 너머의 구간을 맡지 않는다
    stop = Math.min(
      stop,
      this.enter(
        c,
        zones.filter((z) => z.from < line),
        gap,
        lead,
        dt,
      ),
    )
    stop = Math.min(stop, this.avoid(c, reach))
    if (c.route) stop = Math.min(stop, this.halt(c, c.route, dt))
    const v0 = Math.max(0.3, limit)
    let a = ACCEL * (1 - (c.v / v0) ** 4)
    if (c.v > v0) a = Math.max(-3.5, (v0 - c.v) * 1.5)
    const follow = (g: number, v: number, rest: number) => {
      const want = rest + Math.max(0, c.v * HEADWAY + (c.v * (c.v - v)) / (2 * Math.sqrt(ACCEL * BRAKE)))
      return ACCEL * (1 - (c.v / v0) ** 4 - (want / Math.max(0.05, g)) ** 2)
    }
    if (gap < Infinity) a = Math.min(a, follow(gap, lead, GAP))
    if (stop < Infinity) a = Math.min(a, follow(stop, 0, 0.7))
    a = Math.max(-7, a)
    let v = Math.max(0, c.v + a * dt)
    // 남은 거리보다 멀리 가지 않는다
    v = Math.min(v, Math.max(0, Math.min(gap - 0.6, stop) / dt))
    if (v < 0.02 && a <= 0) v = 0
    c.braking = a < -0.7 || v < 0.05
    return v
  }

  /** 다음 정류장까지의 거리. 섰으면 기다린 시간을 세고, 다 기다렸으면 그다음 정류장으로 넘긴다 */
  private halt(c: Car, r: Route, dt: number) {
    const stop = r.stops[r.next]
    const n = r.lanes.length
    let d = -c.s
    for (let k = 0; k < n; k++) {
      const i = (r.i + k) % n
      if (i === stop.i && d + stop.s > -0.5) {
        d += stop.s
        if (d > 0.8 || c.v > 0.05) return Math.max(0, d)
        r.left -= dt
        if (r.left > 0) return 0
        r.next = (r.next + 1) % r.stops.length
        r.left = STAND
        return Infinity
      }
      d += this.tracks[r.lanes[i]].length
      if (d > 60) break
    }
    return Infinity
  }

  /**
   * 회전 교차로에 들어갈 자리를 맡는다. 다 찼으면 설 자리까지의 거리, 아니면 Infinity.
   * 서는 자리는 고리의 바로 앞이 아니라, 고리 안의 차가 스치는 구간을 비켜난 곳이다. 그 구간을 깔고 서면 안의 차가 나가지 못해 다시 물린다
   */
  private ringLine(c: Car, zones: { from: number; to: number; id: number }[], before: Car | null, gap: number) {
    let line = Infinity
    for (const r of this.rings) {
      if (r.cars.has(c) || r.lanes.has(c.lane)) {
        if (!r.cars.get(c) && r.lanes.has(c.lane)) r.cars.set(c, true)
        continue
      }
      let d = this.tracks[c.lane].length - c.s
      let first = Infinity
      for (const l of c.ahead) {
        if (r.lanes.has(l)) {
          first = d - 1
          break
        }
        d += this.tracks[l].length
      }
      if (first === Infinity) continue
      let on = false
      for (const z of [...zones].sort((p, q) => q.from - p.from)) {
        if (!r.zones.has(z.id) || z.from > first || z.to < first - c.length) continue
        if (z.from <= 0) on = true
        else first = z.from - 1
      }
      if (first > (c.v * c.v) / (2 * BRAKE) + 8) continue
      // 앞차가 아직 자리를 못 맡았으면 따라 기다린다. 뒤차가 먼저 맡으면 앞차에 막혀 아무도 들어가지 못한다
      if (!on && before && gap < first && !r.cars.has(before)) continue
      if (!on && !r.queue.includes(c)) r.queue.push(c)
      // 먼저 온 차부터. 그러지 않으면 한쪽 길이 끝없이 기다린다
      if (on || (r.cars.size < IN_RING && r.queue[0] === c)) {
        r.cars.set(c, false)
        r.queue = r.queue.filter((q) => q !== c)
      } else line = Math.min(line, Math.max(0, first))
    }
    return line
  }

  /** 스치는 구간의 자리를 맡는다. 못 맡으면 그 앞까지의 거리를 돌려준다 */
  private enter(c: Car, zones: { from: number; to: number; id: number; side: 0 | 1 }[], gap: number, lead: number, dt: number) {
    zones.sort((p, q) => p.from - q.from)
    // 같은 구간을 두 번 지나는 길(고리)도 있어, 이번에 지날 몫까지 맡았는지를 본다
    const leaves = (z: { to: number }) => c.run + z.to + c.length + 0.6
    const holds = (z: { id: number; to: number }) => c.held.some((h) => h.id === z.id && h.until > leaves(z) - 0.5)
    const taken = (s: Set<Car>) => s.size > (s.has(c) ? 1 : 0)
    const decide = (c.v * c.v) / (2 * BRAKE) + 7
    for (let i = 0; i < zones.length; i++) {
      if (holds(zones[i])) continue
      const start = zones[i].from - 1
      if (start > decide) break
      // 다음 구간과의 사이에 차가 다 들어가지 못하면 한꺼번에 맡는다. 구간 하나를 막고 서서 다음을 기다리면 서로 물린다
      let end = zones[i].to
      const group = [zones[i]]
      // 회전 교차로 안은 차가 둘뿐이라 하나씩 맡아도 물리지 않는다. 한꺼번에 맡으면 한 바퀴를 통째로 바라다가 바로 뒤차에 막힌다
      const inRing = (id: number) => this.rings.some((r) => r.zones.has(id) && r.cars.has(c))
      for (let j = i + 1; j < zones.length && zones[j].from - end < c.length + 3 && !(inRing(zones[i].id) && inRing(zones[j].id)); j++) {
        group.push(zones[j])
        end = Math.max(end, zones[j].to)
      }
      const want = group.filter((z) => !holds(z))
      const free = want.every((z) => !taken(this.holders[z.id][1 - z.side]) && (!this.claims[z.id] || this.claims[z.id] === c))
      // 구간을 다 지나서 설 자리가 있을 때만 맡는다. 앞차에 막혀 구간 안에 서면 서로 물린다.
      // 긴 구간(좁은 길)은 앞차가 달리고 있으면 뒤따른다
      const room = gap > end + c.length + GAP || (gap > start && lead > 2.5 && end - start > 25) || c.wait > PATIENCE
      if (free && (room || start < 0)) {
        for (const z of want) {
          this.holders[z.id][z.side].add(c)
          c.held.push({ id: z.id, until: leaves(z) })
          if (this.claims[z.id] === c) this.claims[z.id] = null
        }
        c.wait = 0
        continue
      }
      if (c.v < 0.4) c.wait += dt
      // 여럿을 나눠 맡으면 서로 물리므로 다 비어 있을 때만 맡는다
      if (c.wait > 4 && want.every((z) => !this.claims[z.id])) for (const z of want) this.claims[z.id] = c
      return Math.max(0, start)
    }
    return Infinity
  }

  /** 걷는 사람 앞에서 멈춘다 */
  private avoid(c: Car, reach: number) {
    const p = [0, 0]
    this.place(c, 0, p)
    let stop = Infinity
    for (const o of this.obstacles) {
      const near = (q: number[]) => Math.hypot(q[0] - p[0], q[1] - p[1]) < reach + q[2] + 2
      const body = o.body.filter(near)
      let soon = (o.soon ?? []).filter(near)
      if (!body.length && !soon.length) continue
      const mine = this.circles(c)
      const touch = (q: number[], x: number, z: number, more: number) => Math.hypot(q[0] - x, q[1] - z) < q[2] + (c.half ?? HALF) + more
      if (soon.length && mine.some((m) => soon.some((q) => touch(q, m[0], m[1], 0.05)))) soon = []
      const q = [0, 0]
      for (let d = 0; d < Math.min(reach, stop); d += 0.8) {
        this.place(c, d - HALF, q)
        if (body.some((b) => touch(b, q[0], q[1], 0.25)) || soon.some((b) => touch(b, q[0], q[1], 0.15))) {
          stop = Math.max(0, d - 1.6)
          break
        }
      }
    }
    return stop
  }

  private advance(c: Car, dt: number) {
    c.s += c.v * dt
    c.run += c.v * dt
    while (c.s > this.tracks[c.lane].length) {
      c.s -= this.tracks[c.lane].length
      c.past.unshift(c.lane)
      if (c.past.length > 10) c.past.pop()
      c.lane = c.ahead.shift()!
      if (c.route) c.route.i = (c.route.i + 1) % c.route.lanes.length
    }
    if (c.held.length) this.release(c, c.run)
    // 꼬리까지 빠져나오면 고리의 자리를 내준다
    for (const r of this.rings) if (r.cars.get(c) && !r.lanes.has(c.lane) && c.s > c.length + 0.6) r.cars.delete(c)
    c.still = c.v < 0.05 ? c.still + dt : 0
  }
}
