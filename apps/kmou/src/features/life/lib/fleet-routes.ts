export interface RouteInfo {
  kind: string
  length: number
  beam: number
  /** m/s */
  speed: number
  /** 닫힌 고리면 계속 돌고, 아니면 끝에서 사라졌다가 처음에서 다시 온다 */
  closed: boolean
  /** 물길의 점 수 */
  n: number
}

/** 물길의 양 끝(9km 밖)에서 이 거리(m)에 걸쳐 커지고 작아진다. 툭 나타나지 않게 한다 */
const FADE = 500

/** 물길 하나를 따라 가는 배. 지나온 자리도 물을 수 있어 항적이 길을 따라 휜다 */
export class Route {
  readonly length: number
  private at: Float32Array

  constructor(
    readonly info: RouteInfo,
    /** x, z를 이어 붙인 점 */
    private pts: ArrayLike<number>,
    /** 지금까지 온 거리(m) */
    public s = 0,
  ) {
    this.at = new Float32Array(info.n)
    for (let i = 1; i < info.n; i++) this.at[i] = this.at[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1])
    this.length = this.at[info.n - 1]
  }

  advance(dt: number) {
    this.s = (this.s + this.info.speed * dt) % this.length
  }

  /** 지금 자리에서 d만큼 앞(음수면 뒤)의 x, z */
  place(d: number, out: number[]) {
    const { closed } = this.info
    const s = closed ? (((this.s + d) % this.length) + this.length) % this.length : Math.min(this.length, Math.max(0, this.s + d))
    let lo = 0
    let hi = this.at.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (this.at[m] <= s) lo = m
      else hi = m
    }
    const f = (s - this.at[lo]) / (this.at[hi] - this.at[lo] || 1)
    out[0] = this.pts[lo * 2] + (this.pts[hi * 2] - this.pts[lo * 2]) * f
    out[1] = this.pts[lo * 2 + 1] + (this.pts[hi * 2 + 1] - this.pts[lo * 2 + 1]) * f
  }

  /** 배의 방위(three의 y축 회전). 뱃머리와 고물의 자리로 정해 둥글게 돈다 */
  yaw() {
    const a = [0, 0]
    const b = [0, 0]
    const half = Math.max(20, this.info.length * 0.6)
    this.place(half, a)
    this.place(-half, b)
    return Math.atan2(-(a[1] - b[1]), a[0] - b[0])
  }

  /** 다 보이면 1, 물길의 끝이면 0 */
  presence() {
    return this.info.closed ? 1 : Math.min(1, this.s / FADE, (this.length - this.s) / FADE)
  }
}
