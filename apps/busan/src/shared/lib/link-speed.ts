/** 지난 이만큼(초)의 일을 주로 본다. 통신은 금방 바뀌고, 파일 하나가 끝날 때마다 튀는 값은 고르게 해야 한다 */
const MEMORY = 6

/** 받은 양에서 통신의 빠르기를 잰다. 받을 것이 없어 논 시간은 빼므로 마지막으로 잰 값이 남는다. */
export class LinkSpeed {
  private bytes = 0
  private seconds = 0
  private since: number | null = null

  /** 받기 시작했다. now는 ms */
  begin(now: number) {
    this.since ??= now
  }

  /** 파일 하나가 끝났다. bytes = 통신으로 온 크기(모르면 0. 셈에 넣지 않는다), more = 아직 받는 것이 남았는지 */
  end(bytes: number, now: number, more: boolean) {
    if (!bytes) {
      if (!more) this.since = null
      return
    }
    const dt = Math.max(0, now - (this.since ?? now)) / 1000
    const keep = Math.exp(-dt / MEMORY)
    this.bytes = this.bytes * keep + bytes
    this.seconds = this.seconds * keep + dt
    this.since = more ? now : null
  }

  /** 초당 MB. 아직 잰 것이 거의 없으면 빠르다고 본다 */
  get rate() {
    return this.seconds < 0.5 ? Infinity : this.bytes / 1e6 / this.seconds
  }
}
