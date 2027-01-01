/** 잰 프레임 시간으로 화질 단계를 오르내린다. 0이 가장 좋은 단계다. */
export interface GovernorRules {
  /** 이보다 느리면 한 단계 내린다(ms). 40 = 초당 25장 */
  slow: number
  /** 이보다 빠르면 여유가 있다고 본다(ms). 22 = 초당 45장 */
  fast: number
  /** 올리기 전에 여유가 이어져야 하는 시간(초) */
  patience: number
  /** 이보다 느리면(ms) 쓰기 어려운 것이라 기다리지 않고 바로 다시 내린다. 66 = 초당 15장 */
  severe: number
  /** 한 번 내린 뒤 또 내리기까지(초), 다시 올려 보기까지(초). 기기가 뜨거워져 느려질 때 화질이 한꺼번에 무너지지 않게 한다 */
  between: number
  recover: number
  /** 올렸다가 다시 내려온 단계를 다시 시도하기까지(초). 실패할 때마다 네 배 */
  retry: number
}

/**
 * 기준은 초당 30장이다. 60Hz 화면에서 프레임 간격은 16.7, 33.3, 50ms로 떨어지므로
 * 33.3(30장)은 그대로 두고, 50(20장)이면 내리고, 16.7(60장)이면 여유로 본다.
 */
export const RULES: GovernorRules = { slow: 40, fast: 22, patience: 6, severe: 66, between: 8, recover: 25, retry: 60 }

/** 한 번 판단하는 데 모으는 시간(ms)과 장 수 */
const WINDOW = 1000
const MIN_FRAMES = 12
/** 느린 구간이 이만큼 이어져야 내린다. 구역이 켜지거나 큰길로 돌아설 때의 1~2초는 화질을 낮출 까닭이 아니다 */
const SLOW_WINDOWS = 3
/** 내려도 나아지지 않아 멈춘 뒤 다시 살피기까지(ms) */
const LOCK = 60_000
/** 바꾼 뒤 쉬는 시간(ms). 새 해상도의 그림판과 셰이더를 만드는 멈춤을 재지 않으려는 것 */
const REST = 1800

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]

/**
 * 오르내림이 되풀이되지 않는 장치 셋: 느림과 빠름 사이를 비워 두고(hysteresis),
 * 올렸다가 실패한 단계는 점점 오래 막고, 두 번 내려도 나아지지 않으면 화질 탓이 아니라고 보고 되돌린 뒤 멈춘다.
 * 뜨거워진 기기도 내린 만큼 나아지지 않는 것처럼 보이므로, 1분 뒤에 다시 살펴 또 그러면 되돌리지 않고 내려간 채로 둔다.
 */
export class QualityGovernor {
  private frames: number[] = []
  private since = 0
  private restUntil = 0
  private slowWindows = 0
  private calmSince = -1
  private raisedAt = -Infinity
  private failures: number[]
  private blockedUntil: number[]
  private before: { ms: number; level: number } | null = null
  private useless = 0
  private streakFrom = 0
  private loweredAt = -Infinity
  private lockedAt = 0
  /** 멈춘 횟수. 두 번째부터는 되돌리지 않는다 */
  private locks = 0
  locked = false

  constructor(
    readonly levels: number,
    public level = 0,
    private rules = RULES,
  ) {
    this.failures = Array(levels).fill(0) as number[]
    this.blockedUntil = Array(levels).fill(0) as number[]
  }

  /** 자료를 받거나 탭이 가려졌던 동안의 값은 버린다. */
  rest(now: number, ms = REST) {
    this.frames = []
    this.since = now
    this.restUntil = Math.max(this.restUntil, now + ms)
  }

  /** 한 장의 시간(ms)을 넣는다. 단계를 바꿔야 하면 true. */
  sample(ms: number, now: number): boolean {
    if (this.locked && now - this.lockedAt > LOCK) this.locked = false
    if (this.locked || now < this.restUntil) {
      this.since = now
      return false
    }
    this.frames.push(ms)
    if (now - this.since < WINDOW || this.frames.length < MIN_FRAMES) return false
    const m = median(this.frames)
    this.frames = []
    this.since = now
    return this.judge(m, now)
  }

  private judge(ms: number, now: number) {
    if (this.before) {
      this.useless = ms > this.before.ms * 0.93 ? this.useless + 1 : 0
      if (this.useless >= 2) {
        const again = this.locks++ > 0
        this.locked = true
        this.lockedAt = now
        this.useless = 0
        this.before = null
        if (again) return false
        this.level = this.streakFrom
        return true
      }
      this.before = null
    }
    if (ms > this.rules.slow) {
      this.calmSince = -1
      const severe = ms > this.rules.severe
      if (++this.slowWindows < (severe ? 2 : SLOW_WINDOWS) || this.level >= this.levels - 1) return false
      if (!severe && now - this.loweredAt < this.rules.between * 1000) return false
      if (now - this.raisedAt < 30_000) {
        const n = ++this.failures[this.level]
        this.blockedUntil[this.level] = now + this.rules.retry * 1000 * 4 ** (n - 1)
      }
      if (!this.useless) this.streakFrom = this.level
      this.before = { ms, level: this.level }
      this.loweredAt = now
      return this.move(this.level + 1, now)
    }
    this.slowWindows = 0
    if (ms > this.rules.fast) {
      this.calmSince = -1
      return false
    }
    if (this.calmSince < 0) this.calmSince = now
    if (this.level === 0 || now - this.calmSince < this.rules.patience * 1000 || now < this.blockedUntil[this.level - 1]) return false
    if (now - this.loweredAt < this.rules.recover * 1000) return false
    this.raisedAt = now
    return this.move(this.level - 1, now)
  }

  private move(to: number, now: number) {
    this.level = to
    this.slowWindows = 0
    this.calmSince = -1
    this.rest(now)
    return true
  }
}
