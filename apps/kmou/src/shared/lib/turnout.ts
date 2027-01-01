/** 나타나거나 사라지는 데 걸리는 시간(초)과, 여럿이 한꺼번에 바뀌지 않게 흩어 놓는 시간(초) */
const FADE = 1.4
const SPREAD = 9

/** 지금 화면에서의 사정: 보이지 않는다 / 멀리 보인다 / 가까이 보인다 */
export type Seen = 'hidden' | 'far' | 'near'

/**
 * 시간대에 따라 나와 있는 수가 달라지는 것들(사람, 차)의 드나듦. 앞에서부터 keep개를 남긴다.
 * 보는 앞에서 툭 사라지지 않게, 보이지 않는 것은 바로 바꾸고, 멀리 보이는 것은 하나씩 서서히 바꾸고, 가까이 보이는 것은 눈에서 벗어나기를 기다린다.
 */
export class Turnout {
  /** 나와 있는 정도(0~1) */
  readonly here: Float32Array
  private wait: Float32Array
  private keep = -1
  private night = -1

  constructor(
    readonly count: number,
    private random: () => number,
  ) {
    this.here = new Float32Array(count)
    this.wait = new Float32Array(count)
  }

  /** 아직 나오지 않은 것이 나올 차례인지 */
  due(i: number) {
    return i < this.keep && this.here[i] === 0 && this.wait[i] <= 0
  }

  /** night = 지금 시간대(0~1). 한 프레임에 크게 바뀌었으면 시간대를 바로 옮긴 것(첫 화면)이라 기다리지 않고 맞춘다 */
  update(dt: number, night: number, keep: number, seen: (i: number) => Seen) {
    const snap = Math.abs(night - this.night) > 0.3
    this.night = night
    if (keep !== this.keep) {
      this.keep = keep
      for (let i = 0; i < this.count; i++) this.wait[i] = this.random() * SPREAD
    }
    for (let i = 0; i < this.count; i++) {
      const goal = i < keep ? 1 : 0
      if (this.here[i] === goal) continue
      this.wait[i] -= dt
      const view = snap ? 'hidden' : seen(i)
      if (view === 'hidden') this.here[i] = goal
      // 이미 바뀌는 중이면 가까워져도 마저 바꾼다
      else if ((view === 'far' && this.wait[i] <= 0) || (this.here[i] > 0 && this.here[i] < 1))
        this.here[i] = goal ? Math.min(1, this.here[i] + dt / FADE) : Math.max(0, this.here[i] - dt / FADE)
    }
  }
}
