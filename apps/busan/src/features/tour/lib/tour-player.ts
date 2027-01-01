import type { TourPath, TourPose } from './tour-path'

export type TourState = 'idle' | 'playing' | 'paused'

/** 투어의 시계. 멈추고 이을 때 속도를 서서히 바꾼다. */
export class TourPlayer {
  state: TourState = 'idle'
  time = 0
  /** 지금 재생 속도(0~1). 갑자기 서거나 튀어 나가지 않게 한다 */
  rate = 0

  constructor(readonly path: TourPath) {}

  play(from = this.time) {
    this.time = from >= this.path.duration ? 0 : from
    this.rate = 0
    this.state = 'playing'
  }

  pause() {
    if (this.state === 'playing') this.state = 'paused'
  }

  stop() {
    this.state = 'idle'
    this.time = 0
    this.rate = 0
  }

  get part() {
    return this.path.partAt(this.time)
  }

  /** 시간을 보내고 지금 자세를 돌려준다. 끝나면 state가 idle이 된다. */
  advance(dt: number): TourPose {
    const goal = this.state === 'playing' ? 1 : 0
    // 일시정지는 0.8초, 출발은 1.6초에 걸친다
    const step = dt / (goal ? 1.6 : 0.8)
    this.rate += Math.max(-step, Math.min(step, goal - this.rate))
    this.time = Math.min(this.path.duration, this.time + dt * this.rate)
    const pose = this.path.poseAt(this.time)
    if (this.time >= this.path.duration) this.stop()
    return pose
  }
}
