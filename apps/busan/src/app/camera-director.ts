import { Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu'
import type { FlyControls } from '../features/engine'
import { TourPlayer, Travel, fromQuaternion, toQuaternion, type Pose, type TourPath, type TravelOptions } from '../features/tour'
import { WarpPath, type WarpPose } from '../features/online'
import { ARRIVAL, hoverRate, shouldWait } from './arrival'
import type { Waypoint } from './view-readiness'

/** 자유 비행에서 돌아갈 가로 시야각(도). 망원 화각에서 움직이기 시작하면 여기로 넓힌다 */
const FREE_FOV = 62
/** 투어에서 타일을 앞서 부르는 시간(초). 초속 140m면 약 350m 앞 */
const LEAD = 2.5
/** 순간 이동이 하늘에서 도착지를 기다리는 가장 긴 시간(초) */
const WARP_WAIT = 3
/** 옮겨 가는 길을 미리 보는 자리의 수 */
const LOOKS = 9
/** 길 앞의 타일이 비어 있는 동안의 빠르기, 한 번 옮겨 가는 동안 기다릴 수 있는 시간(초). 느린 통신에서는 이만큼만 기다리고 간다 */
const HOLD = { rate: 0.12, most: 1.6 }

export interface DirectorEvents {
  /** 투어가 켜지고 꺼지고 멈출 때, 구간이 바뀔 때 */
  tour?: () => void
  part?: (name: string) => void
  /** 도착할 자리를 기다리느라 하늘에 머무는지가 바뀔 때 */
  waiting?: (on: boolean) => void
}

/**
 * 카메라를 누가 움직이는지 정한다: 사용자(free), 장소 사이의 이동(travel), 투어(tour).
 * 어느 때든 사용자가 손을 대면 그 자리의 속도를 이어받아 사용자에게 넘긴다.
 */
export class CameraDirector {
  mode: 'free' | 'travel' | 'tour' = 'free'
  player: TourPlayer | null = null
  /** 투어 중이거나 투어를 멈춰 둔 상태 */
  touring = false
  events: DirectorEvents = {}
  private travel: Travel | null = null
  private warp: WarpPath | null = null
  /** 순간 이동의 장면이 끊길 때 */
  onCut?: () => void
  private arrive?: () => void
  private velocity = new Vector3()
  private part = -1
  private rate = 1
  private held = 0
  private awaited = 0
  private told = false
  /** 기다리는 한도를 넘겨, 정밀 구역이 켜지기 전에 먼저 내려섰는지. 그 뒤에 바뀌는 거리는 안개로 덮는다(city-screen.ts) */
  early = false

  constructor(
    private camera: PerspectiveCamera,
    private controls: FlyControls,
    private groundAt: (x: number, z: number) => number,
    private roofAt: (x: number, z: number) => number,
    private fit: () => void,
    /** 도착할 자리의 정밀 구역이 아직 켜지지 않았는지, 그 자리의 타일에 길과 가게가 아직 없는지 */
    private waiting: (goal: Vector3) => { zone: boolean; bare: boolean },
    /** 움직임을 줄이라는 설정이면 화면을 덮었다 열며 자리만 바꾼다 */
    private cut: ((jump: () => void) => void) | null,
    /** 길에서 곧 볼 자리의 땅이 아직 비어 있는지 */
    private gap: () => boolean = () => false,
  ) {
    controls.onUserInput = () => this.release()
  }

  pose(): Pose {
    return { position: this.camera.position.clone(), ...fromQuaternion(this.camera.quaternion), hfov: this.camera.userData.hfov as number }
  }

  apply(p: Pose) {
    this.camera.position.copy(p.position)
    toQuaternion(p, this.camera.quaternion)
    if (this.camera.userData.hfov !== p.hfov) {
      this.camera.userData.hfov = p.hfov
      this.fit()
    }
  }

  get warping() {
    return !!this.warp
  }

  /** 장소로 옮겨 가는 길이 하늘로 떠오르는지 */
  get flying() {
    return this.mode === 'travel' && (!!this.warp || (this.travel?.apex ?? 0) > 35)
  }

  /** 옮겨 가는 길에서 온 몫(0~1). 옮기는 중이 아니면 1 */
  get progress() {
    return this.mode === 'travel' ? (this.travel?.progress ?? this.warp?.progress ?? 1) : 1
  }

  /** 타일을 불러올 중심. 이동 중에는 도착할 곳, 투어에서는 조금 앞. */
  focus(): Vector3 {
    if (this.mode === 'travel') return this.goal
    if (this.mode === 'tour' && this.player) return this.player.path.poseAt(this.player.time + LEAD * this.player.rate).position
    return this.camera.position
  }

  /** 앞으로 지날 자리들. 옮기는 중과 투어 중에만 있다. 타일을 보기 전에 올려 두는 데 쓴다 */
  upcoming(): Waypoint[] {
    const out: Waypoint[] = []
    const add = (at: number, p: Pose) => out.push({ at, position: p.position, quaternion: toQuaternion(p, new Quaternion()), hfov: p.hfov })
    const tour = (from: number, delay: number) => {
      const { path, rate } = this.player!
      for (const s of [0.4, 1, 1.8, 2.8]) add(delay + s, path.poseAt(from + s * Math.max(rate, 0.5)))
    }
    if (this.mode === 'travel' && this.travel) {
      const { progress, seconds } = this.travel
      const left = 1 - progress
      for (let i = 1; i <= LOOKS; i++) add((left * i * seconds) / LOOKS, this.travel.poseAt(progress + (left * i) / LOOKS))
      if (this.touring && this.player) tour(this.player.time, left * seconds)
    } else if (this.mode === 'tour' && this.player) tour(this.player.time, 0)
    else if (this.mode === 'travel' && this.warp) {
      const { progress, seconds } = this.warp
      for (let i = 1; i <= LOOKS; i++) {
        const left = ((1 - progress) * i) / LOOKS
        add(left * seconds, { ...this.warp.poseAt(progress + left), roll: 0, hfov: FREE_FOV })
      }
    }
    return out
  }

  private goal = new Vector3()

  jump(p: Pose) {
    this.stopMoving()
    this.apply(p)
    this.controls.sync()
  }

  moveTo(p: Pose, done?: () => void, opt: Partial<TravelOptions> = {}) {
    this.controls.walking = false
    if (this.cut) {
      this.cut(() => {
        this.jump(p)
        done?.()
      })
      return
    }
    this.controls.enabled = false
    this.warp = null
    this.travel = new Travel(this.pose(), p, { groundAt: this.groundAt, roofAt: this.roofAt, ...opt })
    this.goal.copy(p.position)
    this.arrive = done
    this.mode = 'travel'
    this.rate = 1
    this.held = this.awaited = 0
    this.early = false
  }

  /** 하늘로 끊어 올라갔다가 목적지에 내려앉는다. 도중에는 손을 대도 멈추지 않는다 */
  warpTo(p: WarpPose, done?: () => void) {
    if (this.touring) this.endTour()
    const pose = { ...p, roll: 0, hfov: FREE_FOV }
    // 움직임을 줄이라는 설정이면 화면을 덮었다 열며 자리만 바꾼다
    this.moveTo(pose, done)
    if (this.cut) return
    this.travel = null
    this.warp = new WarpPath(this.pose(), p, (x, z) => this.groundAt(x, z) + this.roofAt(x, z))
  }

  private fall(dt: number, warp: WarpPath) {
    // 도착할 거리를 다 받을 때까지 하늘에 조금 더 머문다
    const rate =
      warp.progress > 0.5 && warp.progress < 0.7 && this.awaited < WARP_WAIT && (this.waiting(this.goal).zone || this.waiting(this.goal).bare) ? 0.1 : 1
    if (rate < 1) this.awaited += dt
    const { cut, ...pose } = warp.advance(dt * rate)
    this.apply({ ...pose, roll: 0, hfov: FREE_FOV })
    if (cut) this.onCut?.()
    if (warp.done) this.land()
  }

  private land() {
    this.early = this.waiting(this.goal).zone
    this.stopMoving()
    this.velocity.set(0, 0, 0)
    this.controls.sync()
    const done = this.arrive
    this.arrive = undefined
    done?.()
  }

  /** 투어를 처음부터, 또는 time초부터. 지금 자리에서 경로까지 이어 간다. */
  startTour(path: TourPath, time?: number) {
    this.player ??= new TourPlayer(path)
    this.touring = true
    this.part = -1
    const player = this.player
    if (time !== undefined) player.time = time >= path.duration ? 0 : time
    player.state = 'playing'
    this.moveTo(path.poseAt(player.time), () => {
      player.play(player.time)
      this.controls.enabled = false
      this.mode = 'tour'
    })
    this.events.tour?.()
  }

  toggleTour() {
    if (!this.player || !this.touring) return
    if (this.player.state === 'playing' && this.mode !== 'free') {
      this.player.pause()
      if (this.mode === 'travel') this.release()
    } else this.startTour(this.player.path)
    this.events.tour?.()
  }

  endTour() {
    this.player?.stop()
    if (this.touring && this.mode !== 'free') this.handOver()
    this.touring = false
    this.events.tour?.()
  }

  /** 사용자에게 넘긴다. 투어였다면 멈춰 두고 이어 갈 수 있게 한다. */
  release() {
    if (this.mode === 'free' || this.warp) return
    this.player?.pause()
    this.handOver()
    this.events.tour?.()
  }

  private handOver() {
    this.stopMoving()
    // 이동하는 중의 빠른 속도(초속 수 km)까지 이어받으면 도시 밖으로 날아간다
    this.controls.sync(this.velocity.clampLength(0, 160))
  }

  private stopMoving() {
    this.mode = 'free'
    this.travel = null
    this.warp = null
    this.tell(false)
    this.controls.enabled = true
  }

  update(dt: number) {
    const before = this.camera.position.clone()
    if (this.mode === 'travel' && this.travel) {
      this.apply(this.travel.advance(dt * this.pace(dt)))
      if (this.travel.done) this.land()
    } else if (this.mode === 'travel' && this.warp) this.fall(dt, this.warp)
    else if (this.mode === 'tour' && this.player) this.fly(dt, this.player)
    else {
      this.controls.update(dt)
      this.widen(dt)
    }
    if (dt > 0 && this.mode !== 'free') this.velocity.copy(this.camera.position).sub(before).divideScalar(dt)
  }

  /** 길 앞이 비어 있으면 채워질 때까지 천천히 간다. 갑자기 서지 않게 빠르기를 이어서 바꾼다 */
  private pace(dt: number) {
    const wait = this.held < HOLD.most && this.gap()
    if (wait) this.held += dt
    const { progress, seconds } = this.travel!
    let rate = wait ? HOLD.rate : 1
    const hover = shouldWait({ progress, waited: this.awaited, ...this.waiting(this.goal) })
    if (hover) {
      this.awaited += dt
      rate = Math.min(rate, hoverRate(progress, seconds))
    }
    this.tell(hover && this.awaited > ARRIVAL.notice)
    this.rate += (rate - this.rate) * (1 - Math.exp(-dt * 12))
    return this.rate
  }

  private tell(on: boolean) {
    if (on === this.told) return
    this.told = on
    this.events.waiting?.(on)
  }

  private fly(dt: number, player: TourPlayer) {
    this.apply(player.advance(dt))
    if (player.state === 'idle') {
      this.touring = false
      this.handOver()
      this.events.tour?.()
      return
    }
    // 멈춘 자리에서는 조작을 켜 두어 둘러볼 수 있게 한다
    if (player.state === 'paused' && player.rate === 0) this.release()
    if (player.part !== this.part) {
      this.part = player.part
      this.events.part?.(player.path.parts[this.part].name)
    }
  }

  private widen(dt: number) {
    const now = this.camera.userData.hfov as number
    if (this.controls.speed < 0.5 || Math.abs(now - FREE_FOV) < 0.05) return
    this.camera.userData.hfov = now + (FREE_FOV - now) * (1 - Math.exp(-dt * 1.2))
    this.fit()
  }
}
