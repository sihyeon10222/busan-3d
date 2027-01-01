/** 이보다 짧게(ms) 끝나는 받기는 알리지 않는다. 날 때마다 깜빡이면 읽을 수 없다 */
const AFTER = 700
/** 다 받은 뒤 이만큼(ms) 더 본다. 잇달아 받는 사이에 꺼졌다 켜지지 않게 한다 */
const LINGER = 600
/** 이보다 오래(ms) 걸리면 느린 까닭이 있다고 알린다 */
const SLOW = 12_000

export interface LoadView {
  percent: number
  slow: boolean
}

/** 남은 일의 수를 받아 구석의 표시에 보일 값을 정한다. 일이 도중에 늘어도 몫이 뒤로 가지 않는다 */
export class LoadMeter {
  private since = -1
  private last = 0
  private most = 0
  private percent = 0

  /** left = 아직 남은 일의 수. 보일 것이 없으면 null */
  update(left: number, now: number): LoadView | null {
    if (left > 0) {
      if (this.since < 0) {
        this.since = now
        this.most = this.percent = 0
      }
      this.last = now
      this.most = Math.max(this.most, left)
      this.percent = Math.min(99, Math.max(this.percent, Math.floor((1 - left / this.most) * 100)))
    } else if (this.since >= 0 && now - this.last > LINGER) this.since = -1
    if (this.since < 0 || this.last - this.since < AFTER) return null
    return { percent: this.percent, slow: now - this.since > SLOW }
  }
}
