export interface ShipInfo {
  kind: string
  length: number
  beam: number
  /** m/s */
  speed: number
  /** 길의 점 수 */
  n: number
}

export interface Ship extends ShipInfo {
  color: number[]
}

/** 배 한 척의 지금 자리 */
export interface ShipPlace {
  /** x, y, z, 방위, 앞뒤 흔들림 */
  now: Float32Array
  before: Float32Array
}

const HULL = [
  [0.45, 0.05, 0.04],
  [0.04, 0.1, 0.28],
  [0.05, 0.2, 0.12],
  [0.5, 0.5, 0.48],
  [0.03, 0.04, 0.05],
].map((c) => c.map((v) => Math.round(Math.sqrt(v) * 255)))

/** 앞배와의 간격을 살피는 주기(초) */
const LOOK_EVERY = 0.7

/** 배마다 닫힌 물길을 따라 흐른다. 너울에 따라 조금 흔들리고, 앞이 막히면 늦춘다. */
export class FleetRoutes {
  readonly ships: Ship[]
  private at: { from: number; s: Float32Array; pos: number; place: ShipPlace; fresh: boolean; rate: number; want: number }[] = []
  private time = 0
  private looked = 0

  constructor(
    info: ShipInfo[],
    private pts: Float32Array,
  ) {
    let from = 0
    this.ships = info.map((q, i) => {
      const s = new Float32Array(q.n)
      for (let k = 1; k < q.n; k++)
        s[k] = s[k - 1] + Math.hypot(pts[(from + k) * 3] - pts[(from + k - 1) * 3], pts[(from + k) * 3 + 2] - pts[(from + k - 1) * 3 + 2])
      this.at.push({
        from,
        s,
        pos: s[q.n - 1] * ((i * 0.618) % 1),
        place: { now: new Float32Array(5), before: new Float32Array(5) },
        fresh: true,
        rate: 1,
        want: 1,
      })
      from += q.n
      return { ...q, color: HULL[i % HULL.length] }
    })
  }

  update(dt: number, draw: (ship: Ship, place: ShipPlace, i: number) => void) {
    this.time += dt
    this.looked -= dt
    const here = [0, 0]
    const ahead = [0, 0]
    this.ships.forEach((ship, i) => {
      const a = this.at[i]
      const total = a.s[ship.n - 1]
      a.rate += (a.want - a.rate) * Math.min(1, dt * 0.4)
      a.pos = (a.pos + ship.speed * a.rate * dt) % total
      this.point(i, a.pos, here)
      // 뱃머리는 길의 조금 앞을 보게 해 부드럽게 돈다
      this.point(i, a.pos + ship.length * 0.7 + 20, ahead)
      const { now, before } = a.place
      before.set(now)
      now[0] = here[0]
      now[1] = Math.sin(this.time * 0.7 + i * 2.1) * Math.min(0.35, 4 / ship.length)
      now[2] = here[1]
      now[3] = Math.atan2(-(ahead[1] - here[1]), ahead[0] - here[0])
      now[4] = Math.sin(this.time * 0.55 + i * 1.3) * Math.min(0.03, 0.4 / ship.length)
      if (a.fresh) before.set(now)
      a.fresh = false
    })
    if (this.looked <= 0) this.lookAhead()
    this.ships.forEach((ship, i) => draw(ship, this.at[i].place, i))
  }

  /** 뱃머리 앞에 다른 배가 있으면 늦춘다. 서로 마주 보면 번호가 큰 쪽이 늦춘다. */
  private lookAhead() {
    this.looked = LOOK_EVERY
    this.ships.forEach((a, i) => {
      const p = this.at[i].place.now
      let rate = 1
      this.ships.forEach((b, j) => {
        if (i === j) return
        const q = this.at[j].place.now
        const dx = q[0] - p[0]
        const dz = q[2] - p[2]
        const reach = (a.length + b.length) / 2
        const d = Math.hypot(dx, dz)
        if (d > reach + 140) return
        const along = dx * Math.cos(p[3]) - dz * Math.sin(p[3])
        const side = Math.abs(dx * Math.sin(p[3]) + dz * Math.cos(p[3]))
        if (along < 0 || side > (a.beam + b.beam) / 2 + 18 + Math.abs(Math.sin(p[3] - q[3])) * b.length * 0.5) return
        const facing = Math.cos(p[3] - q[3]) < -0.2
        if (facing && i < j) return
        rate = Math.min(rate, Math.max(0.12, (d - reach - 20) / 120))
      })
      this.at[i].want = rate
    })
  }

  /** i번째 배가 s(m)만큼 뒤에 있던 자리. 항적을 놓을 때 쓴다 */
  behind(i: number, s: number, out: number[]) {
    this.point(i, this.at[i].pos - s, out)
  }

  /** 지금 빠르기의 비율(0~1) */
  rate(i: number) {
    return this.at[i].rate
  }

  private point(i: number, where: number, out: number[]) {
    const a = this.at[i]
    const n = this.ships[i].n
    const total = a.s[n - 1]
    const s = ((where % total) + total) % total
    let lo = 0
    let hi = n - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (a.s[m] <= s) lo = m
      else hi = m
    }
    const t = (s - a.s[lo]) / Math.max(1e-3, a.s[hi] - a.s[lo])
    const p = this.pts
    const j = (a.from + lo) * 3
    const k = (a.from + hi) * 3
    out[0] = p[j] + (p[k] - p[j]) * t
    out[1] = p[j + 2] + (p[k + 2] - p[j + 2]) * t
  }
}
