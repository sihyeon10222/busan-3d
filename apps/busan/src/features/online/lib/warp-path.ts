import { Vector3 } from 'three/webgpu'

export interface WarpPose {
  position: Vector3
  yaw: number
  pitch: number
}

interface Shot {
  seconds: number
  /** 몫(0~1)에서의 자세 */
  at(k: number): WarpPose
}

/** 곧장 내려다보는 기울기. 꼭 -90도면 방향을 잃는다 */
const DOWN = -1.52
/** 하늘에서 멈추는 높이(m). 낮은 것부터 */
const HEIGHTS = [90, 360, 1000]
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const smooth = (k: number) => k * k * (3 - 2 * k)
const nearTurn = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from))

/**
 * 하늘로 세 번 끊어 올라가 목적지 위로 미끄러진 뒤, 다시 끊어 내려앉는 순간 이동.
 * 장면이 끊기는 순간마다 화면을 번쩍이는 것은 부르는 쪽이 한다(shot이 바뀔 때).
 */
export class WarpPath {
  readonly seconds: number
  private shots: Shot[]
  private time = 0
  /** 지금 몇 번째 장면인지 */
  shot = 0

  /** topAt은 그 자리에서 가장 높은 곳(땅이나 지붕)의 높이 */
  constructor(from: WarpPose, to: WarpPose, topAt: (x: number, z: number) => number, ceiling = Infinity) {
    const over = (p: Vector3, h: number) => new Vector3(p.x, Math.min(ceiling, topAt(p.x, p.z) + h), p.z)
    const yaw = nearTurn(from.yaw, to.yaw)
    const far = Math.hypot(to.position.x - from.position.x, to.position.z - from.position.z)
    // 한 장면 안에서도 조금씩 떠오르거나 가라앉아야 사진처럼 굳어 보이지 않는다
    const hang = (p: Vector3, h: number, y: number, rise: number): Shot => ({
      seconds: 0.45,
      at: (k) => ({ position: over(p, h * (1 + rise * k)), yaw: y, pitch: DOWN }),
    })
    // 이미 높이 떠 있으면 그보다 낮은 장면은 건너뛴다
    const above = from.position.y - topAt(from.position.x, from.position.z)
    const up = HEIGHTS.filter((h, i) => h > above || i === HEIGHTS.length - 1)
    const top = HEIGHTS[HEIGHTS.length - 1]
    const a = over(from.position, top * 1.1)
    const b = over(to.position, top * 1.1)
    const back = new Vector3(Math.sin(to.yaw), 0, Math.cos(to.yaw))
    this.shots = [
      ...up.map((h) => hang(from.position, h, from.yaw, 0.1)),
      {
        seconds: Math.min(1.8, 0.7 + far / 5000),
        at: (k) => ({ position: new Vector3().lerpVectors(a, b, smooth(k)), yaw: mix(from.yaw, yaw, smooth(k)), pitch: DOWN }),
      },
      hang(to.position, HEIGHTS[1], yaw, -0.1),
      hang(to.position, HEIGHTS[0], yaw, -0.1),
      {
        // 마지막에는 어깨 뒤 조금 위에서 제자리로 내려앉는다
        seconds: 0.9,
        at: (k) => {
          const left = (1 - k) ** 3
          return {
            position: to.position
              .clone()
              .addScaledVector(back, 7 * left)
              .setY(to.position.y + 5 * left),
            yaw: to.yaw,
            pitch: to.pitch - 0.35 * left,
          }
        },
      },
    ]
    // 하늘에서 미끄러지는 장면은 마지막으로 올라간 장면에서 끊지 않고 잇는다
    this.pan = up.length
    this.seconds = this.shots.reduce((s, x) => s + x.seconds, 0)
  }
  private pan: number

  get progress() {
    return this.time / this.seconds
  }
  get done() {
    return this.time >= this.seconds
  }

  /** 시간을 흘린다. 장면이 끊겼으면 cut이 true다 */
  advance(dt: number): WarpPose & { cut: boolean } {
    const before = this.time === 0 ? -1 : this.shot
    this.time = Math.min(this.seconds, this.time + dt)
    const { i, pose } = this.look(this.time)
    this.shot = i
    return { ...pose, cut: i !== before && i !== this.pan }
  }

  poseAt(k: number): WarpPose {
    return this.look(k * this.seconds).pose
  }

  private look(t: number) {
    let i = 0
    while (i < this.shots.length - 1 && t >= this.shots[i].seconds) t -= this.shots[i++].seconds
    return { i, pose: this.shots[i].at(Math.min(1, t / this.shots[i].seconds)) }
  }
}
