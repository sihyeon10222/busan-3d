import type { PerspectiveCamera, Vector3 } from 'three/webgpu'
import type { LookController, PlaceLook, TimeKey } from '../features/look'
import { createPlaceLight } from './place-light'
import type { View } from './view'

/** 돌아다니는 동안 빛을 다시 맞추는 간격(ms). 부를 때마다 환경맵을 다시 구우므로 매 프레임 할 수 없다 */
const EVERY = 800
/** 시간대가 섞이는 시간(ms). look-controller의 1.5초보다 조금 길게 */
const TIME_BLEND = 1600
/** 노출이 다 따라온 뒤 환경맵을 한 번 더 굽기까지(ms) */
const SETTLE = 3000

/** 장소·투어·자유 비행마다 노출과 시간대를 언제 바꿀지 정한다. 빛의 계산은 look 기능이 한다. */
export class SceneLight {
  private at: (e: { x: number; y: number; z: number; ground: number; yaw: number }) => PlaceLook
  private current: PlaceLook
  private changed = -1e9
  private settleAt = Infinity
  private waiting: PlaceLook | null = null
  private wantTime: TimeKey
  private timeAt = -1e9
  private air: PlaceLook

  constructor(
    private look: LookController,
    views: View[],
    private groundAt: (x: number, z: number) => number,
    first: PlaceLook,
  ) {
    this.at = createPlaceLight(views, groundAt)
    this.current = first
    this.wantTime = look.time
    this.air = views.find((v) => v.id === 'w4_nampo') ?? first
  }

  get time() {
    return this.wantTime
  }

  /** 섞이는 도중에 또 바꾸면 하늘이 튀므로, 앞의 것이 끝난 뒤에 바꾼다. */
  setTime(t: TimeKey) {
    this.wantTime = t
  }

  jump(p: PlaceLook) {
    this.waiting = null
    this.set(p, true)
  }

  /**
   * 이동할 때. 어두운 골목으로 갈 때 하늘에서 미리 노출을 열면 화면이 하얗게 날아가므로 내려앉을 때까지 미룬다.
   * flying: 하늘로 떠올라 가는 길. 골목에서 골목으로 갈 때도 가는 동안에는 하늘의 노출로 닫아 둔다
   */
  travelTo(p: PlaceLook, flying = false) {
    if (flying && p.exposure > this.air.exposure + 0.3) {
      this.waiting = p
      if (this.current.exposure > this.air.exposure + 0.3) this.set(this.air)
    } else if (p.exposure > this.current.exposure + 0.3) this.waiting = p
    else {
      this.waiting = null
      this.set(p)
    }
  }

  /** 도착할 자리의 빛. */
  near(x: number, y: number, z: number, yaw: number) {
    return this.at({ x, y, z, ground: this.groundAt(x, z), yaw })
  }

  /** 자유롭게 움직이는 동안. */
  follow(camera: PerspectiveCamera, yaw: number, now: number) {
    if (now - this.changed < EVERY || this.waiting) return
    const p = camera.position
    this.maybe(this.near(p.x, p.y, p.z, yaw))
  }

  /** 투어. 영상과 같은 노출(1.55 + 경로의 보정값). */
  tour(ev: number, now: number) {
    if (now - this.changed < EVERY) return
    this.waiting = null
    this.maybe({ exposure: 1.55 + ev })
  }

  private maybe(p: PlaceLook) {
    const c = this.current
    if (Math.abs(p.exposure - c.exposure) > 0.025) this.set(p)
  }

  private set(p: PlaceLook, instant = false) {
    this.current = p
    this.changed = performance.now()
    this.settleAt = instant ? Infinity : this.changed + SETTLE
    this.look.setPlace(p, instant)
  }

  /** eye = 카메라의 자리(구름이 읽는다), low = 땅 가까이 내려왔거나 이동이 끝났다 */
  update(dt: number, now: number, eye: Vector3, low: boolean) {
    if (this.waiting && low) {
      this.set(this.waiting)
      this.waiting = null
    }
    // 환경맵은 바꾼 순간의 색으로 한 번만 구워진다. 노출이 다 따라온 뒤 한 번 더 구워 도착지의 색으로 맞춘다
    if (now >= this.settleAt) {
      this.settleAt = Infinity
      this.look.setPlace(this.current)
    }
    if (this.wantTime !== this.look.time && now - this.timeAt > TIME_BLEND) {
      this.timeAt = now
      this.look.setTime(this.wantTime)
    }
    this.look.update(dt, eye)
  }
}
