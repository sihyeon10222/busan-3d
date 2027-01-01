/** 한 번 판단하는 데 모으는 장 수 */
const WINDOW = 40
/** 늦은 장이 이보다 많으면 그 간격을 지키지 못하는 것이고, 이보다 적으면 여유가 있을지 모른다 */
const LATE = { many: 0.2, few: 0.05 }
/** 이보다 긴 간격(ms)으로는 늘리지 않는다. 60Hz의 두 칸(초당 30장)까지다. 그래도 늦으면 화질을 낮출 일이다 */
const LONGEST = 35
/** 간격을 한 칸 줄여 보기까지 기다리는 시간(ms). 줄여 봐서 안 되면 두 배씩 늘린다 */
const PATIENCE = { first: 10_000, most: 160_000 }
/** 줄여 본 뒤 이 시간(ms) 안에 늦으면 줄인 것이 잘못이다 */
const TRIAL = 4000
/** 화면의 주기를 어림하는 데 모으는 신호 수 */
const TICKS = 50
/** 흔한 화면의 주기(ms). 30Hz는 iOS의 저전력 모드다 */
const PERIODS = [1000 / 30, 1000 / 60, 1000 / 90, 1000 / 120, 1000 / 144]

/**
 * 화면의 새로 고침 신호 가운데 몇 번에 한 번 그릴지 정한다. 한 장에 20ms가 드는 기기를 그대로 두면 16.7ms와 33.3ms가 섞여
 * 평균은 초당 45장이어도 떨리는 것처럼 보인다. 지킬 수 있는 가장 짧은 간격으로 고르게 그리는 편이 매끄럽다.
 */
export class FramePacer {
  /** 신호 몇 번에 한 번 그리는지 */
  every = 1
  /** 화면의 주기(ms) */
  period = 1000 / 60
  private deltas: number[] = []
  private longer = 0
  private lastTick = 0
  private lastDraw = 0
  private drawn = 0
  private late = 0
  private slow = 0
  private changed = 0
  private wait: number = PATIENCE.first
  private trial = false

  constructor(public enabled = true) {}

  /** 새로 고침 신호마다 부른다. 이번에 그릴 차례면 true. must면 차례가 아니어도 그린다(창의 크기가 바뀐 때) */
  tick(now: number, must = false) {
    this.watch(now - this.lastTick)
    this.lastTick = now
    const gap = Math.round((now - this.lastDraw) / this.period)
    if (this.enabled && !must && gap < this.every) return false
    this.lastDraw = now
    this.count(gap > this.every, now)
    return true
  }

  /** 자료를 받느라 멈칫한 동안이나 탭이 가려졌던 동안의 것은 세지 않는다. */
  rest() {
    this.drawn = this.late = this.slow = 0
  }

  private watch(delta: number) {
    this.deltas.push(delta)
    if (this.deltas.length < TICKS) return
    // 그리기가 밀리면 신호도 건너뛴다. 짧은 쪽이 화면의 주기다
    const short = this.deltas.sort((a, b) => a - b)[Math.floor(TICKS * 0.2)]
    this.deltas = []
    if (short < 5 || short > 40) return
    const seen = PERIODS.reduce((p, q) => (Math.abs(q - short) < Math.abs(p - short) ? q : p))
    // 그리기가 줄곧 밀리면 더 긴 주기로 보인다. 짧아지는 쪽은 바로 믿고, 길어지는 쪽은 한동안 이어질 때만 믿는다(다른 화면으로 옮긴 창, 저전력 모드)
    this.longer = seen > this.period ? this.longer + 1 : 0
    if (seen === this.period || (this.longer > 0 && this.longer < 8)) return
    // 주기를 잘못 알았어도 지금 지키는 간격(ms)은 그대로 둔다
    this.every = Math.max(1, Math.round((this.every * this.period) / seen))
    this.period = seen
    this.longer = 0
    this.rest()
  }

  private count(late: boolean, now: number) {
    this.drawn++
    if (late) this.late++
    if (this.drawn < WINDOW) return
    const share = this.late / this.drawn
    this.drawn = this.late = 0
    if (share > LATE.many) {
      if (++this.slow < (this.trial ? 1 : 2) || (this.every + 1) * this.period > LONGEST) return
      if (this.trial) this.wait = Math.min(PATIENCE.most, this.wait * 2)
      this.move(this.every + 1, now, false)
      return
    }
    this.slow = 0
    if (this.trial && now - this.changed > TRIAL) {
      this.trial = false
      this.wait = PATIENCE.first
    }
    if (share < LATE.few && this.every > 1 && now - this.changed > this.wait) this.move(this.every - 1, now, true)
  }

  private move(to: number, now: number, trial: boolean) {
    this.every = to
    this.trial = trial
    this.changed = now
    this.slow = 0
  }
}
