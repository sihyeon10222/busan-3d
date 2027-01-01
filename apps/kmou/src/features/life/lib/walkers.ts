/** 보도를 따라 걷는 사람들. 그리기를 모르는 순수 계산이다. 좌표는 three의 x, z */

/** 걷는 길 하나. 닫힌 고리면 한 구획을 돌고, 아니면 끝에서 쉬었다가 돌아온다 */
export class Way {
  readonly length: number
  private at: Float32Array

  constructor(
    readonly closed: boolean,
    /** x, z, 높이를 이어 붙인 점 */
    private pts: Float32Array,
  ) {
    const n = pts.length / 3
    this.at = new Float32Array(n)
    for (let i = 1; i < n; i++) this.at[i] = this.at[i - 1] + Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2])
    this.length = this.at[n - 1]
  }

  place(s: number, out: number[]) {
    const w = this.closed ? ((s % this.length) + this.length) % this.length : Math.min(this.length, Math.max(0, s))
    let lo = 0
    let hi = this.at.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (this.at[m] <= w) lo = m
      else hi = m
    }
    const f = (w - this.at[lo]) / (this.at[hi] - this.at[lo] || 1)
    for (let k = 0; k < 3; k++) out[k] = this.pts[lo * 3 + k] + (this.pts[hi * 3 + k] - this.pts[lo * 3 + k]) * f
  }
}

export interface Walker {
  way: number
  s: number
  dir: 1 | -1
  /** 바라는 빠르기와 지금 빠르기(m/s) */
  pace: number
  v: number
  /** 가려는 쪽에서 볼 때 길의 가운데에서 오른쪽으로 비켜 걷는 거리(m) */
  aside: number
  /** 지금 비켜 있는 거리(m). 길을 앞으로 볼 때의 오른쪽이 양수라 돌아서도 그대로다. 걷는 동안에만 바뀐다 */
  lat: number
  /** 지금까지 걸은 거리(m). 걸음의 위상이 된다 */
  gone: number
  /** 끝에서 쉬는 남은 시간(초). 마지막 TURN초 동안 돌아선다 */
  rest: number
  /** 제자리걸음으로 돌아서는 중인지 */
  turning: boolean
  /** 돌아선 뒤 아직 제 쪽(오른쪽)으로 다 건너가지 못했으면 true. 마주 선 사람이 기다려 준다 */
  crossing: boolean
  /** 나와 있지 않으면(밤) true. 걷지 않고 남의 길도 막지 않는다 */
  away: boolean
  /** 막혀서 서 있은 시간(초) */
  stuck: number
  /** 나란히 걷는 짝. 앞에 있는 것으로 치지 않는다 */
  mate: Walker | null
  /** 지금 자리(x, z, 높이)와 보는 방위(three의 y축 회전) */
  at: number[]
  yaw: number
}

/** 마주 오는 사람과 비켜 가도록 저마다 오른쪽으로 붙는 거리와, 짝과의 사이(m) */
const KEEP = 0.3
const PAIR = 0.62
/** 앞사람과 두는 사이(m). 끝에서 쉬는 사람은 돌아서서 건너올 자리까지 남긴다 */
const GAP = 1.5
const GAP_REST = 2.6
/** 돌아서는 데 걸리는 시간(초)과, 그동안 제자리걸음의 빠르기(m/s) */
const TURN = 1.7
const SHUFFLE = 0.62
/** 1m를 걷는 동안 옆으로 옮기는 거리의 상한(m) */
const DRIFT = 0.45
/** 짝이 있는 사람은 이 안(m)에 마주 오는 사람이 있으면 앞뒤로 선다. 뒤로 물러서는 거리(m) */
const MEET = 10
const FILE = 0.95
/** 좁은 끝에서 여럿이 서로를 기다리며 영영 서지 않게, 이만큼(초) 막혔으면 앞사람을 잠시 보지 않는다 */
const PATIENCE = 14

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
const limit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export class Walkers {
  readonly list: Walker[] = []

  constructor(
    private ways: Way[],
    private random: () => number,
  ) {}

  /** 길의 길이에 비례해 한 사람(또는 나란히 걷는 둘)을 놓는다 */
  add(couple: boolean) {
    const total = this.ways.reduce((n, w) => n + w.length, 0)
    let way = 0
    let s = 0
    // 이미 있는 사람과 겹치지 않는 자리를 찾는다
    for (let tries = 0; tries < 20; tries++) {
      let pick = this.random() * total
      way = 0
      while (pick > this.ways[way].length && way < this.ways.length - 1) pick -= this.ways[way++].length
      s = this.random() * this.ways[way].length
      if (!this.list.some((o) => o.way === way && Math.abs(this.along(this.ways[way], s, o.s)) < 3)) break
    }
    const dir = this.random() < 0.5 ? 1 : -1
    const pace = (couple ? 1.02 : 1.12) + this.random() * (couple ? 0.16 : 0.36)
    const make = (aside: number): Walker => {
      const w: Walker = {
        way,
        s,
        dir,
        pace,
        v: pace,
        aside,
        lat: aside * dir,
        gone: this.random() * 9,
        rest: 0,
        turning: false,
        crossing: false,
        away: false,
        stuck: 0,
        mate: null,
        at: [0, 0, 0],
        yaw: 0,
      }
      this.stand(w, w.s, w.lat, w.at)
      w.yaw = this.heading(w)
      this.list.push(w)
      return w
    }
    const one = make(KEEP)
    if (!couple) return [one]
    const two = make(KEEP - PAIR)
    // 짝은 걸음을 맞추되 똑같지는 않다
    two.gone = one.gone + 0.12
    one.mate = two
    two.mate = one
    return [one, two]
  }

  /** 길의 from에서 to까지의 거리(m, 앞쪽이 양수). 고리면 가까운 쪽으로 잰다 */
  private along(way: Way, from: number, to: number) {
    const d = to - from
    return way.closed ? d - Math.round(d / way.length) * way.length : d
  }

  /** 길의 s에서 앞을 보는 단위 벡터 */
  private ahead(way: Way, s: number): [number, number] {
    const a = [0, 0, 0]
    const b = [0, 0, 0]
    way.place(s + 0.6, a)
    way.place(s - 0.6, b)
    const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1
    return [(a[0] - b[0]) / l, (a[1] - b[1]) / l]
  }

  /** 길의 s에서 오른쪽으로 lat만큼 비킨 자리. 앞이 (x, z)면 오른쪽은 (-z, x)다 */
  private stand(w: Walker, s: number, lat: number, out: number[]) {
    const way = this.ways[w.way]
    const [x, z] = this.ahead(way, s)
    way.place(s, out)
    out[0] -= z * lat
    out[1] += x * lat
  }

  /** 길을 따라 가려는 쪽의 방위 */
  private heading(w: Walker) {
    const [x, z] = this.ahead(this.ways[w.way], w.s)
    return Math.atan2(-z * w.dir, x * w.dir)
  }

  /** 가는 쪽의 끝까지 남은 거리(m) */
  private left(w: Walker) {
    const { length } = this.ways[w.way]
    return w.dir === 1 ? length - w.s : w.s
  }

  /** 짝 가운데 왼쪽에 선 사람이 짝보다 얼마나 뒤에 서야 하는지(m). 마주 오는 사람이 있으면 앞뒤로 선다 */
  private file(w: Walker) {
    const way = this.ways[w.way]
    const lead = w.mate!
    for (const o of this.list) {
      if (o.away || o === w || o === lead || o.way !== w.way || o.dir === w.dir) continue
      const d = this.along(way, lead.s, o.s) * w.dir
      if (d > -2.4 && d < MEET) return FILE
    }
    return 0
  }

  /** 이번 걸음에 바라는 빠르기 */
  private wish(w: Walker, block: { x: number; z: number } | null) {
    const way = this.ways[w.way]
    let want = w.pace
    const c = Math.cos(w.yaw)
    const s = -Math.sin(w.yaw)
    const ahead = (x: number, z: number) => {
      const dx = x - w.at[0]
      const dz = z - w.at[1]
      const along = dx * c + dz * s
      return Math.abs(dx * s - dz * c) < 0.5 && along > 0 ? along : Infinity
    }
    for (const o of this.list) {
      if (w.stuck > PATIENCE) break
      if (o.away || o === w || o === w.mate || o.way !== w.way) continue
      // 마주 걷는 사람은 저마다 오른쪽이라 비켜 간다. 막 돌아서서 건너오는 사람만 기다린다
      if (o.dir !== w.dir && o.rest <= 0 && (!o.crossing || w.crossing)) continue
      const gap = o.dir !== w.dir || (!way.closed && this.left(o) < 1.5) ? GAP_REST : GAP
      const d = ahead(o.at[0], o.at[1])
      if (d < gap + 0.8) want = Math.min(want, Math.max(0, (o.dir === w.dir ? o.v : 0) + (d - gap) * 0.8))
    }
    if (block) {
      const d = ahead(block.x, block.z)
      if (d < 1.9) want = Math.min(want, Math.max(0, (d - 1.1) * 1.4))
    }
    // 끝에서는 걸음을 늦추다 선다
    if (!way.closed) want = Math.min(want, 0.35 + this.left(w) * 1.1)
    return want
  }

  /** block = 비켜 설 사람(카메라가 걷는 중이면 그 자리). 없으면 null */
  step(dt: number, block: { x: number; z: number } | null) {
    const wants = this.list.map((w) => (w.away || w.rest > 0 ? 0 : this.wish(w, block)))
    this.list.forEach((w, i) => {
      if (w.away || w.rest > 0) return
      let want = wants[i]
      /** 비켜 걸을 거리 */
      let aside = w.aside
      if (w.mate) {
        const m = w.mate
        // 짝이 앞선 거리. 오른쪽 사람은 짝을 기다려 주고, 왼쪽 사람이 짝에게 맞춘다
        const lead = this.along(this.ways[w.way], w.s, m.s) * w.dir
        if (w.aside > 0) {
          if (-lead > FILE + 0.25) want *= 0.6
          // 짝이 막혔으면 함께 선다. 앞뒤로 섰을 때는 뒤의 짝이 막힌 것에 매이지 않는다
          if (lead > -0.4) want = Math.min(want, wants[this.list.indexOf(m)])
        } else {
          const behind = this.file(w)
          want = Math.min(want * 1.25, Math.max(0, m.v + (lead - behind) * 0.9))
          // 짝이 끝에 닿아 기다리면 끝까지 마저 간다
          if (!behind && !this.ways[w.way].closed && this.left(m) < 0.05) want = Math.max(want, 0.3)
          // 짝의 어깨를 치지 않게, 뒤로 물러선 만큼만 짝의 뒤로 들어간다
          aside += PAIR * limit((lead - 0.15) / (FILE - 0.3), 0, 1)
        }
      }
      this.walk(w, want, aside, dt)
    })
    for (const w of this.list) if (!w.away && w.rest > 0) this.pause(w, dt)
  }

  private walk(w: Walker, want: number, aside: number, dt: number) {
    const way = this.ways[w.way]
    w.v += (want - w.v) * Math.min(1, dt * 3.5)
    if (w.v < 0.04 && want < 0.04) w.v = 0
    const run = w.v * dt
    const lat = w.lat + limit(aside * w.dir - w.lat, -DRIFT * run, DRIFT * run)
    // 굽은 길에서는 가운데 줄과 비킨 자리가 가는 거리가 다르다. 몸이 제 빠르기로 가게 길에서의 걸음을 고친다
    const next = [0, 0, 0]
    let ds = run
    this.stand(w, w.s + ds * w.dir, lat, next)
    for (let k = 0; k < 2 && run > 0; k++) {
      ds *= limit(run / (Math.hypot(next[0] - w.at[0], next[1] - w.at[1]) || run), 0.3, 1.6)
      this.stand(w, w.s + ds * w.dir, lat, next)
    }
    const dx = next[0] - w.at[0]
    const dz = next[1] - w.at[1]
    const moved = Math.hypot(dx, dz)
    w.s += ds * w.dir
    w.lat = lat
    w.gone += moved
    w.at = next
    if (moved > 1e-6) w.yaw += turn(w.yaw, Math.atan2(-dz, dx)) * Math.min(1, dt * 7)
    w.stuck = w.v < 0.05 ? w.stuck + dt : w.stuck > PATIENCE ? Math.max(0, w.stuck - dt * 0.25 * PATIENCE) : 0
    if (Math.abs(lat - KEEP * w.dir) < 0.12 || (!way.closed && way.length - this.left(w) > 5)) w.crossing = false
    if (way.closed) w.s = ((w.s % way.length) + way.length) % way.length
    else if (w.dir === 1 ? w.s >= way.length : w.s <= 0) {
      w.s = limit(w.s, 0, way.length)
      w.v = 0
      this.stand(w, w.s, w.lat, w.at)
      this.arrive(w)
    }
  }

  /** 끝에 닿았다. 짝이 있으면 둘 다 닿은 뒤에 함께 쉰다 */
  private arrive(w: Walker) {
    const both = w.mate ? [w, w.mate] : [w]
    if (w.mate && Math.abs(w.mate.s - w.s) > 0.03) return
    const rest = TURN + 1.5 + this.random() * 6
    const dir = w.dir === 1 ? -1 : 1
    // 돌아서면 왼쪽과 오른쪽이 바뀐다. 짝끼리 자리를 맞바꾼 것으로 치면 둘 다 선 자리에서 돌기만 한다
    const asides = both.map((q) => q.aside).reverse()
    both.forEach((q, k) => {
      q.aside = asides[k]
      q.dir = dir
      q.rest = rest
      q.v = 0
      q.crossing = true
    })
  }

  /** 쉬다가 제자리걸음으로 돌아선다 */
  private pause(w: Walker, dt: number) {
    w.v = 0
    w.rest = Math.max(0, w.rest - dt)
    w.turning = w.rest > 0 && w.rest < TURN
    if (w.rest >= TURN) return
    w.gone += SHUFFLE * dt
    const left = turn(w.yaw, this.heading(w))
    // 길의 가운데 쪽으로 돈다: 돌아선 뒤의 오른쪽 사람은 이제까지 왼쪽에 있었으니 오른쪽으로 돈다.
    // 혼자면 반대편으로 건너갈 것이니 왼쪽으로 돈다
    const side = w.mate && w.aside > 0 ? -1 : 1
    const whole = Math.abs(left) > 2.6 ? side * Math.abs(left) : left
    w.yaw += w.rest > 0 ? whole * Math.min(1, (dt / w.rest) * 1.25) : left
  }
}
