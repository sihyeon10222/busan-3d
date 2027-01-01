import { MathUtils, Vector3 } from 'three/webgpu'
import { forwardOf, smooth, turn, type Pose } from './pose'

export interface TravelOptions {
  groundAt: (x: number, z: number) => number
  /** 그 자리의 건물 높이(땅에서 m). 있으면 지붕을 넘어 간다 */
  roofAt?: (x: number, z: number) => number
  /** 가는 동안 화면에 두고 볼 점. 없으면 도착 자세의 시선이 땅에 닿는 곳 */
  focus?: Vector3
  seconds?: number
  /** 떠오르지 않고 곧장 간다(가까운 곳으로 다가갈 때) */
  direct?: boolean
}

const STEPS = 48
/** 지붕을 넘을 때 남기는 높이(m) */
const OVER_ROOF = 9
/** 양 끝에서 속도와 가속도가 0이 되는 5차 곡선 */
const ease = (k: number) => k * k * k * (k * (6 * k - 15) + 10)
/** 건물에 걸리는지 살피는 자리. 양 끝에서 느리게 가는 만큼 촘촘하다 */
const PROBES = Array.from({ length: 95 }, (_, i) => ease((i + 1) / 96))

/** 지붕을 넘는 길에서 옆으로 간 몫과 떠오른 몫(0~1). 오른 다음에 건너간다 */
const across = (s: number) => smooth(s, 0.2, 0.8)
const bump = (s: number) => smooth(s, 0, 0.4) * (1 - smooth(s, 0.6, 1))

/** 시선이 땅에 닿는 점. 하늘을 보고 있으면 400m 앞. */
export const viewFocus = (p: Pose, groundAt: TravelOptions['groundAt']) => {
  const f = forwardOf(p.yaw, p.pitch)
  let d = 30
  for (; d < 1500; d *= 1.12) {
    const y = p.position.y + f.y * d
    if (y <= groundAt(p.position.x + f.x * d, p.position.z + f.z * d)) break
  }
  return p.position.clone().addScaledVector(f, d >= 1500 ? 400 : d)
}

/**
 * 두 자세 사이를 2~3초에 잇는 호. 떠오르며 출발하고, 도착할 때는 시선 뒤쪽 위에서 내려앉는다
 * (골목에서는 길을 따라 내려오게 되어 건물을 뚫는 일이 줄어든다).
 * 그래도 건물에 걸리는 길이면 제자리에서 지붕 위까지 떠오른 뒤 건너가 곧게 내려앉는다.
 */
export class Travel {
  readonly seconds: number
  private curve: [Vector3, Vector3, Vector3, Vector3]
  private focus: Vector3
  private keepFocus: boolean
  private time = 0
  private clearance: number
  /** 0보다 크면 이만큼(m) 떠올라 지붕을 넘는다 */
  private hop = 0
  /** 땅에서 가장 높이 뜬 높이(m) */
  readonly apex: number

  constructor(
    private from: Pose,
    private to: Pose,
    private opt: TravelOptions,
  ) {
    const a = from.position
    const b = to.position
    const dist = a.distanceTo(b)
    this.seconds = opt.seconds ?? MathUtils.clamp(1.5 + 0.3 * Math.log2(1 + dist / 150), 1.6, 3)
    const peak = opt.direct ? 0 : MathUtils.clamp(dist * 0.2, 0, 1400)
    const lift = (p: Vector3) => Math.max(0, peak - 0.6 * Math.max(0, p.y - opt.groundAt(p.x, p.z)))
    const back = forwardOf(to.yaw, 0).multiplyScalar(-Math.min(dist * 0.15, lift(b) * 0.7))
    const straight = b
      .clone()
      .sub(a)
      .multiplyScalar(1 / 3)
    this.curve = [
      a.clone(),
      a
        .clone()
        .add(straight)
        .setY(a.y + straight.y + lift(a)),
      b
        .clone()
        .sub(straight)
        .add(back)
        .setY(b.y - straight.y + lift(b)),
      b.clone(),
    ]
    if (!opt.direct && dist > 400) {
      // 멀리 갈 때는 가로 이동을 가운데로 몰아 양 끝에서 곧게 뜨고 내리게 한다
      this.curve[1].setX(a.x + straight.x * 0.3).setZ(a.z + straight.z * 0.3)
      this.curve[2].setX(b.x - straight.x * 0.15 + back.x).setZ(b.z - straight.z * 0.15 + back.z)
    }
    this.clearance = opt.direct ? 2 : Math.min(70, dist * 0.06)
    if (!opt.direct && this.blocked()) this.hop = this.hopOver(peak)
    this.apex = this.highest()
    this.focus = opt.focus?.clone() ?? viewFocus(to, opt.groundAt)
    this.keepFocus = this.focusIsCalm()
  }

  get progress() {
    return this.time / this.seconds
  }

  get done() {
    return this.time >= this.seconds
  }

  advance(dt: number): Pose {
    this.time = Math.min(this.seconds, this.time + dt)
    return this.poseAt(this.time / this.seconds)
  }

  poseAt(k: number): Pose {
    const s = ease(k)
    const position = this.positionAt(s)
    const { yaw, pitch } = this.directionAt(k, position)
    const tan = (d: number) => Math.tan((d * Math.PI) / 360)
    const hfov = (Math.atan(MathUtils.lerp(tan(this.from.hfov), tan(this.to.hfov), smooth(k))) * 360) / Math.PI
    return { position, yaw, pitch, roll: MathUtils.lerp(this.from.roll, this.to.roll, smooth(k)), hfov }
  }

  private topAt(x: number, z: number) {
    return this.opt.groundAt(x, z) + (this.opt.roofAt?.(x, z) ?? 0)
  }

  /** 떠나거나 내려앉는 자리의 바로 곁. 높이 그림은 8m 칸이라 골목에 선 사람도 건물 안으로 나온다 */
  private beside(x: number, z: number) {
    const [a, , , b] = this.curve
    return Math.min(Math.hypot(x - a.x, z - a.z), Math.hypot(x - b.x, z - b.z)) < 10
  }

  /** 지금의 호가 건물을 뚫는지 */
  private blocked() {
    for (const s of PROBES) {
      const p = this.positionAt(s)
      if (this.beside(p.x, p.z)) continue
      if ((this.opt.roofAt?.(p.x, p.z) ?? 0) > 2 && p.y < this.topAt(p.x, p.z) + 2) return true
    }
    return false
  }

  private hopOver(peak: number) {
    const [a, , , b] = this.curve
    const above = (p: Vector3) => Math.max(0, p.y - this.opt.groundAt(p.x, p.z))
    let h = Math.max(peak * 0.75 - 0.6 * Math.max(above(a), above(b)), 12)
    for (const s of PROBES) {
      const u = across(s)
      const [x, z] = [a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u]
      if (this.beside(x, z)) continue
      h = Math.max(h, (this.topAt(x, z) + OVER_ROOF - MathUtils.lerp(a.y, b.y, u)) / Math.max(bump(s), 0.1))
    }
    return Math.min(h, 1400)
  }

  private highest() {
    let h = 0
    for (let i = 0; i <= STEPS; i++) {
      const p = this.positionAt(i / STEPS)
      h = Math.max(h, p.y - this.opt.groundAt(p.x, p.z))
    }
    return h
  }

  private positionAt(s: number) {
    const [a, b, c, d] = this.curve
    if (this.hop)
      return a
        .clone()
        .lerp(d, across(s))
        .add(new Vector3(0, this.hop * bump(s), 0))
    const r = 1 - s
    const p = a
      .clone()
      .multiplyScalar(r * r * r)
      .addScaledVector(b, 3 * r * r * s)
      .addScaledVector(c, 3 * r * s * s)
      .addScaledVector(d, s * s * s)
    // 산을 뚫지 않게, 땅에서 떨어질 높이와 부드러운 최댓값을 쓴다. 양 끝에서는 원래 높이가 그대로 나온다
    const w = Math.sin(Math.PI * s) ** 2
    const floor = this.opt.groundAt(p.x, p.z) + this.clearance * w + 1
    const over = p.y - floor
    const k = 20 * w
    p.y = w < 1e-4 ? p.y : floor + (over + Math.sqrt(over * over + k * k)) / 2
    return p
  }

  private lookAt(p: Vector3) {
    const d = this.focus.clone().sub(p)
    return { yaw: Math.atan2(-d.x, -d.z), pitch: MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -1.3, 1.3) }
  }

  private directionAt(k: number, p: Vector3) {
    const { from, to } = this
    if (!this.keepFocus) {
      const e = smooth(k, 0.05, 0.95)
      return { yaw: from.yaw + turn(from.yaw, to.yaw) * e, pitch: MathUtils.lerp(from.pitch, to.pitch, e) }
    }
    const look = this.lookAt(p)
    const e = smooth(k, 0, 0.45)
    const yaw = from.yaw + turn(from.yaw, look.yaw) * e
    const pitch = MathUtils.lerp(from.pitch, look.pitch, e)
    // 지켜보는 점이 도착 시선에서 조금 벗어나 있어도 끝에서는 도착 자세와 꼭 맞춘다
    const f = smooth(k, 0.65, 1)
    return { yaw: yaw + turn(yaw, to.yaw) * f, pitch: MathUtils.lerp(pitch, to.pitch, f) }
  }

  /** 목표의 머리 위를 지나면 시선이 홱 돈다. 초당 160도를 넘게 되는 길에서는 목표를 따라 보지 않는다. */
  private focusIsCalm() {
    this.keepFocus = true
    let last = this.poseAt(0).yaw
    for (let i = 1; i <= STEPS; i++) {
      const yaw = this.poseAt(i / STEPS).yaw
      if (Math.abs(turn(last, yaw)) / (this.seconds / STEPS) > (160 * Math.PI) / 180) return false
      last = yaw
    }
    return true
  }
}
