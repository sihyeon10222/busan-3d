import type { Preset } from './graphics'

/** 이보다 느리면(ms) 해상도를 낮추고, 이보다 빠르면 되돌린다. 30프레임(33ms)을 지키는 것이 목표다 */
const SLOW = 36
const FAST = 21
/** 낮추기까지와 되돌리기까지 지켜보는 시간(ms). 되돌리기는 오래 본다. 자주 오르내리면 화면이 울렁인다 */
const WATCH = 1200
const EASE = 7000
/** 해상도를 낮추는 한계(처음 배율의 몫)와 한 번에 바꾸는 폭 */
const LEAST = 0.55
const STEP = 0.85
/** 이보다 긴 틈(ms)이 한 번뿐이면 탭을 떠났다 온 것이다. 잇달아 오면 정말 느린 기기다 */
const GAP = 400
/** 화면이 30Hz로 묶인 기기(절전 모드의 휴대폰)는 아무리 빨라도 이 사이에 머문다. 여유가 있는지 알 수 없으므로 한 번만 올려 본다 */
const LOCKED = [32.3, 34.3]
/** 가장 낮은 해상도로도 이만큼(ms) 느린 채로 GIVE_UP(ms)이 지나면 단계를 낮출 때다 */
const HOPELESS = SLOW
const GIVE_UP = 5000

/**
 * 느린 기기에서도 30프레임을 지킨다. 프레임 사이의 시간을 보고 그리는 해상도의 몫(LEAST~1)을 정한다.
 * 자료를 받는 동안의 멈칫거림은 해상도와 상관없으므로 세지 않는다.
 */
export class Pace {
  /** 지금 해상도의 몫 */
  scale = 1
  private mean = 16
  private over = 0
  private under = 0
  private stuck = 0
  private locked = 0
  /** 올려 보았다가 되돌아온 해상도. 그 위로는 다시 올려 보지 않는다 */
  private most = 2
  private gaps = 0
  /** 마지막으로 올려 본 해상도와, 그 해상도를 버티지 못한 횟수. 두 번 버거웠으면 그 위로는 올리지 않는다. 오르내릴 때마다 화면이 달라져 깜빡이는 것처럼 보인다 */
  private tried = 0
  private failed = 0
  private cap = 1

  /** elapsed = 지난 프레임부터 흐른 시간(ms), busy = 자료를 받거나 셰이더를 만드는 중인지. 몫이 바뀌면 'scale', 단계를 낮춰야 하면 'preset' */
  frame(elapsed: number, busy: boolean): 'scale' | 'preset' | null {
    this.gaps = elapsed > GAP ? this.gaps + 1 : 0
    if (busy || this.gaps === 1) {
      this.over = this.under = this.locked = 0
      return null
    }
    elapsed = Math.min(elapsed, GAP)
    this.mean += (elapsed - this.mean) * 0.08
    this.over = this.mean > SLOW ? this.over + elapsed : 0
    this.under = this.mean < FAST ? this.under + elapsed : 0
    this.stuck = this.scale <= LEAST && this.mean > HOPELESS ? this.stuck + elapsed : 0
    if (this.stuck > GIVE_UP) {
      this.stuck = 0
      return 'preset'
    }
    if (this.over > WATCH && this.scale > LEAST) {
      const lower = this.scale * STEP
      if (this.scale === this.tried && ++this.failed >= 2) this.cap = lower
      return this.set(lower)
    }
    this.locked = this.mean > LOCKED[0] && this.mean < LOCKED[1] ? this.locked + elapsed : 0
    const up = Math.min(1, this.scale / STEP)
    if (this.under > EASE && this.scale < 1 && up <= this.cap + 0.001) {
      const r = this.set(up)
      this.tried = this.scale
      return r
    }
    if (this.locked > EASE * 2 && this.scale < 1 && up < this.most) {
      this.most = up
      return this.set(up)
    }
    return null
  }

  private set(v: number) {
    this.scale = Math.min(1, Math.max(LEAST, v))
    if (this.scale > 0.98) this.scale = 1
    // 새 해상도의 속도를 처음부터 다시 잰다
    this.over = this.under = this.locked = 0
    this.mean = (SLOW + FAST) / 2
    return 'scale' as const
  }
}

const ORDER: Preset[] = ['low', 'medium', 'high', 'ultra']
/** 한 단계 아래. 가장 낮으면 null */
export const below = (p: Preset): Preset | null => ORDER[ORDER.indexOf(p) - 1] ?? null
/** 둘 가운데 가벼운 쪽 */
export const lighter = (a: Preset, b: Preset): Preset => (ORDER.indexOf(a) < ORDER.indexOf(b) ? a : b)
