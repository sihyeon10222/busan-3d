import { EYE } from '../../../shared/lib/feature'
import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu'
import { CONTROL_DEFAULTS, type ControlPrefs } from './control-prefs'

/**
 * 걷는 동안의 충돌. from에서 to로 가려 할 때 실제로 설 자리를 돌려준다(벽이면 벽을 따라 미끄러진 자리).
 * 높이는 여기서 groundAt + 눈높이로 맞추므로 x와 z만 쓴다.
 */
export type WalkFn = (from: Vector3, to: Vector3) => Vector3

/** 그려지는 지면에서 잰 물가. 8m 격자의 지형은 물가 밖까지 낮게 이어져 이것이 없으면 바다 위로 걸어 나간다 */
export interface Shore {
  /** 물가까지의 거리(m). 물이 +, 땅이 - */
  distance(x: number, z: number): number
  /** 물가에서는 그려지는 지면의 높이, 뭍에서는 terrain 그대로 */
  height(x: number, z: number, terrain: number): number
}

/** 이보다 낮은 땅은 바다로 본다. 지면 자료에서 바다는 꼭 0이고 광안리 백사장 끝은 0.2m쯤이다 */
const WATER = 0.05
/** 물가에서 이만큼(m)은 남기고 선다. 거리 자료의 칸이 4m라 모서리에서 1m쯤 둥글어지는 몫이다 */
const BRINK = 1.5
/** 날아서 갈 수 있는 끝(범위 가운데에서 m)과 가장 높은 고도. 범위(4km) 밖 바다에서 섬을 돌아볼 만큼만 연다 */
const REACH = 6000
const CEILING = 3000
/** 구역이 바닥을 아는지 물을 때 쓰는, 있을 수 없는 높이 */
const PROBE = 1e4
/** 낮게 날 때의 가장 느린 속도(m/s) */
const SLOWEST = 8
/** 한 번에 옮기는 걸음(m). 빨리 달릴 때 얇은 벽을 건너뛰지 않게 나누어 걷는다 */
const PACE = 0.4
/** 마우스만 움직여 둘러볼 때 1px에 도는 각(라디안) */
const LOOK = 0.0022
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

interface Finger {
  x: number
  y: number
}

/**
 * 끌어서 둘러보고, 휠과 자판, 두 손가락으로 움직이는 조작. 높이 날수록 빨라지고, 걸을 때는 땅을 따라간다.
 */
export class FlyControls {
  yaw = 0
  pitch = 0
  /** 투어에서 넘겨받은 기울기. 서서히 0으로 돌아간다 */
  roll = 0
  enabled = true
  walking = false
  /** 지면 높이(m)를 알려 주는 함수. 땅속으로 들어가지 않게 한다 */
  groundAt: (x: number, z: number) => number = () => 0
  /** 구역 기능이 준다. 없으면 땅만 따라간다 */
  walk?: WalkFn
  /** 걷기를 처음 켤 때 받아 온다. 없으면 지형 높이만으로 물을 가린다 */
  shore?: Shore
  /** 사용자가 카메라를 움직이려 한 순간. 투어와 이동을 멈추는 데 쓴다 */
  onUserInput?: () => void
  onDoubleTap?: (x: number, y: number) => void
  /** 보는 사람이 고른 조작. 바꾸면 다음 프레임부터 따른다 */
  prefs: ControlPrefs = { ...CONTROL_DEFAULTS }
  /** 마우스만 움직여 둘러보는 상태가 바뀔 때 */
  onLook?: (on: boolean) => void
  /** 커서를 가두고 마우스만 움직여 둘러보는 중 */
  looking = false
  private lookedAt = -1e9
  /** 끌지 않고 한 번 누른 자리(두 번 누름은 빼고) */
  onTap?: (x: number, y: number) => void
  /** 화면 조이스틱이 미는 방향(x = 오른쪽, y = 앞, 길이 0~1). 자판과 더해진다 */
  stick = { x: 0, y: 0 }
  /** 앉아서 낮아진 눈높이(m). 0이면 서 있다. 움직이려 하면 일어선다(그동안 걸음이 눈높이를 고치지 않는다) */
  seat = 0
  private wantYaw = 0
  private wantPitch = 0
  private keys = new Set<string>()
  private velocity = new Vector3()
  private fingers = new Map<number, Finger>()
  private zoom = 0
  private zoomDir = new Vector3(0, 0, -1)
  private pan = new Vector3()
  private glide = 0
  /** 도착한 자리가 지형보다 낮으면 그 차이(m). 성긴 지형이 길과 갯바위를 덮는 곳이라, 움직인 만큼만 줄여 가며 밀어 올린다 */
  private below: number | null = null
  private lastTap = { t: -1e9, x: 0, y: 0 }
  private moved = 0

  constructor(
    private camera: PerspectiveCamera,
    private el: HTMLElement,
  ) {
    el.addEventListener('pointerdown', (e) => this.down(e))
    el.addEventListener('pointermove', (e) => this.move(e))
    el.addEventListener('pointerup', (e) => this.up(e))
    el.addEventListener('pointercancel', (e) => void this.fingers.delete(e.pointerId))
    el.addEventListener('wheel', (e) => this.wheel(e), { passive: false })
    window.addEventListener('keydown', (e) => this.key(e))
    window.addEventListener('keyup', (e) => this.keys.delete(e.code))
    window.addEventListener('blur', () => this.keys.clear())
    document.addEventListener('pointerlockchange', () => {
      const on = document.pointerLockElement === this.el
      if (on === this.looking) return
      this.looking = on
      this.lookedAt = performance.now()
      this.fingers.clear()
      this.onLook?.(on)
    })
  }

  /** 카메라가 스스로 움직이는 중인지(자판, 휠, 미끄러짐). */
  get speed() {
    return this.velocity.length()
  }

  /** 카메라의 지금 방향을 조작 상태로 옮긴다. 넘겨받은 속도가 있으면 그대로 미끄러지다 선다. */
  sync(velocity?: Vector3) {
    const d = this.camera.getWorldDirection(new Vector3())
    this.yaw = this.wantYaw = Math.atan2(-d.x, -d.z)
    this.pitch = this.wantPitch = Math.asin(MathUtils.clamp(d.y, -1, 1))
    const flat = this.look(0).invert().multiply(this.camera.quaternion)
    // q와 -q가 같은 회전이라 반각을 그대로 두 배 하면 한 바퀴가 붙을 수 있다
    this.roll = Math.atan2(2 * flat.z * flat.w, 1 - 2 * flat.z * flat.z)
    this.zoom = 0
    this.below = null
    this.pan.set(0, 0, 0)
    if (velocity) {
      this.velocity.copy(velocity)
      this.glide = 1.6
    } else {
      this.velocity.set(0, 0, 0)
      this.glide = 0
    }
  }

  /** 서 있는 자리에서 걷기 시작할 수 있는지(물이면 false). */
  canWalk(x = this.camera.position.x, z = this.camera.position.z) {
    // 기능이 아는 바닥(실습선의 갑판과 현문 사다리, 건물 안의 층)은 지형으로는 물이어도 걷는다
    if (this.onZoneFloor(x, z)) return true
    if (this.floor(x, z) <= WATER) return false
    return !this.shore || this.shore.distance(x, z) < -BRINK || this.onZoneFloor(x, z)
  }

  /** 걷는 바닥의 높이(m). 지형 격자는 안벽 끝에서 1m 넘게 꺼지므로 물가에서는 그려지는 지면을 따른다. */
  floor(x: number, z: number) {
    const y = this.groundAt(x, z)
    return this.shore && !this.onZoneFloor(x, z) ? this.shore.height(x, z, y) : y
  }

  /**
   * 구역의 바닥 위인지. 물 위의 다리와 데크, 도시 지면보다 바다로 더 나간 정밀한 모래는 물가 자료에 물로 적혀 있다.
   * 구역은 아는 자리에서만 높이를 고쳐 돌려준다.
   */
  private onZoneFloor(x: number, z: number) {
    if (!this.walk) return false
    const p = new Vector3(x, PROBE, z)
    const q = this.walk(p, p)
    return q.y !== PROBE && Math.hypot(q.x - x, q.z - z) < 1
  }

  /** 물에 막히지 않는 걸음인지. 이미 물가 안쪽을 벗어나 섰으면 뭍으로 돌아오는 걸음은 막지 않는다. */
  private passable(from: Vector3, x: number, z: number) {
    if (this.canWalk(x, z)) return true
    return !!this.shore && !this.canWalk(from.x, from.z) && this.shore.distance(x, z) < this.shore.distance(from.x, from.z)
  }

  /** 지금 누르면 마우스만으로 둘러보기를 시작하는지 */
  get canLook() {
    return this.prefs.look === 'always' || (this.prefs.look === 'walk' && this.walking)
  }

  private startLook() {
    // Esc로 막 빠져나온 직후에는 브라우저가 거절한다. 다시 누르면 된다. 옛 Safari는 약속을 돌려주지 않는다
    const r = this.el.requestPointerLock?.() as Promise<void> | undefined
    r?.catch?.(() => undefined)
  }

  /** 커서를 돌려준다 */
  stopLook() {
    if (this.looking) document.exitPointerLock()
  }

  /** 가리키는 자리. 커서를 가둔 동안에는 화면 한가운데다 */
  private aim(e: MouseEvent) {
    if (!this.looking) return { x: e.clientX, y: e.clientY }
    const r = this.el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  update(dt: number) {
    if (this.looking && this.enabled && !this.canLook) this.stopLook()
    if (!this.enabled) return
    const cam = this.camera
    const k = 1 - Math.exp(-dt * 22)
    this.yaw += (this.wantYaw - this.yaw) * k
    this.pitch += (this.wantPitch - this.pitch) * k
    this.roll *= Math.exp(-dt * 2.2)
    if (Math.abs(this.roll) < 1e-4) this.roll = 0
    const q = this.look(this.roll)
    cam.quaternion.copy(q)
    if (this.walking) this.step(dt)
    else this.fly(dt, q)
    this.zoom *= Math.exp(-dt * 9)
    this.pan.multiplyScalar(Math.exp(-dt * 14))
    this.glide = Math.max(0, this.glide - dt)
    cam.position.x = MathUtils.clamp(cam.position.x, -REACH, REACH)
    cam.position.z = MathUtils.clamp(cam.position.z, -REACH, REACH)
  }

  private fly(dt: number, q: Quaternion) {
    const cam = this.camera
    const a = this.axes()
    const h = Math.max(0, cam.position.y - this.groundAt(cam.position.x, cam.position.z))
    const speed = MathUtils.clamp(h * 0.75, SLOWEST, 900) * this.prefs.fly
    const want = new Vector3(a.right, 0, -a.forward).applyQuaternion(q)
    want.y += a.up
    want.multiplyScalar(a.fast ? this.prefs.sprint : 1).addScaledVector(this.zoomDir, this.zoom * 2.2)
    want.add(this.pan.clone().applyQuaternion(q)).multiplyScalar(speed)
    // 투어를 넘겨받은 직후에는 천천히 서고, 평소에는 바로 따라온다
    const idle = want.lengthSq() === 0
    this.velocity.lerp(want, 1 - Math.exp(-dt * (idle && this.glide > 0 ? 1.6 : 6)))
    cam.position.addScaledVector(this.velocity, dt)
    const floor = this.groundAt(cam.position.x, cam.position.z) + EYE
    this.below = Math.max(0, (this.below ?? Math.min(12, floor - cam.position.y)) - this.velocity.length() * dt * 0.35)
    const lo = floor - this.below
    if (cam.position.y < lo) cam.position.y += (lo - cam.position.y) * Math.min(1, dt * 14)
    cam.position.y = Math.min(Math.max(cam.position.y, lo - 1), CEILING)
  }

  private step(dt: number) {
    const cam = this.camera
    const a = this.axes()
    const forward = MathUtils.clamp(a.forward + this.zoom * 1.6 - this.pan.z, -1.6, 1.6)
    const want = new Vector3(a.right + this.pan.x, 0, -forward).applyAxisAngle(Y, this.yaw)
    if (this.seat > 0) {
      if (want.lengthSq() < 0.01) return
      // 선 눈높이로 되돌린 뒤에 걷는다. 앉은 높이에서 발을 어림하면 바닥 아래로 떨어진다
      cam.position.y += this.seat
      this.seat = 0
    }
    // 실제 걸음(1.4m/s)으로는 한 구역을 도는 데 몇 분이 걸려 기본값도 세 배 넘게 빠르다
    this.velocity.setY(0).lerp(want.multiplyScalar(this.prefs.walk * (a.fast ? this.prefs.sprint : 1)), 1 - Math.exp(-dt * 9))
    const n = Math.max(1, Math.ceil((this.velocity.length() * dt) / PACE))
    for (let i = 0; i < n; i++) this.tread(dt / n)
  }

  private tread(dt: number) {
    const cam = this.camera
    const from = cam.position.clone()
    const to = from.clone().addScaledVector(this.velocity, dt)
    // 물가에서는 막힌 쪽 성분만 버리고 물가를 따라 미끄러진다
    if (!this.passable(from, to.x, to.z)) {
      if (this.passable(from, to.x, from.z)) to.z = from.z
      else if (this.passable(from, from.x, to.z)) to.x = from.x
      else to.copy(from)
    }
    const ground = this.floor(to.x, to.z) + EYE
    to.y = ground
    if (this.walk) {
      to.copy(this.walk(from, to))
      // 구역이 바닥을 모르는 자리면(높이를 그대로 돌려줌) 옮겨진 자리의 땅을 다시 읽는다
      if (to.y === ground) {
        to.y = this.floor(to.x, to.z) + EYE
        // 구역의 바닥이 "있는 자리"라 지나가게 했지만 이 발 높이로는 못 딛는 바닥이었다(부두에 서서 갑판의 테두리 밑으로 들어서는 걸음).
        // 지형으로 물이면 가지 않는다. 그러지 않으면 해수면 높이로 선체 속을 걷는다
        if (this.floor(to.x, to.z) <= WATER) to.copy(from)
      }
    }
    cam.position.set(to.x, from.y + (to.y - from.y) * (1 - Math.exp(-dt * 10)), to.z)
  }

  private look(roll: number) {
    const q = new Quaternion().setFromAxisAngle(Y, this.yaw).multiply(new Quaternion().setFromAxisAngle(X, this.pitch))
    return roll ? q.multiply(new Quaternion().setFromAxisAngle(Z, roll)) : q
  }

  private axes() {
    const on = (...c: string[]) => (c.some((k) => this.keys.has(k)) ? 1 : 0)
    return {
      forward: on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + this.stick.y,
      right: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.stick.x,
      up: on('KeyE', 'Space') - on('KeyQ'),
      fast: on('ShiftLeft', 'ShiftRight') === 1,
    }
  }

  private key(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const t = e.target as HTMLElement
    // 글자 칸과 고르기 상자에서는 방향키, 스페이스가 제 뜻을 지킨다. 단추는 누른 뒤에도 초점이 남으므로 스페이스(누르기)만 비켜 준다
    const free = /^(Key[WASDQE]|Shift(Left|Right))$/.test(e.code)
    if (!free && t.closest?.('input, textarea, select, [role="dialog"]')) return
    if (e.code === 'Space' && t.closest?.('button, a')) return
    this.keys.add(e.code)
    if (/^(Key[WASDQE]|Arrow|Space)/.test(e.code)) {
      e.preventDefault()
      this.onUserInput?.()
    }
  }

  private wheel(e: WheelEvent) {
    e.preventDefault()
    this.onUserInput?.()
    const lines = e.deltaMode === 1 ? 20 : 1
    // 트랙패드로 벌리고 오므리면 ctrl이 붙은 작은 값이 온다
    const d = e.deltaY * lines * (e.ctrlKey ? 5 : 1)
    this.zoom = MathUtils.clamp(this.zoom - Math.sign(d) * Math.min(1.6, Math.abs(d) / 70), -8, 8)
    this.zoomDir.copy(this.ray(this.aim(e).x, this.aim(e).y))
  }

  /** 화면의 한 점을 지나는 시선. */
  ray(x: number, y: number) {
    const r = this.el.getBoundingClientRect()
    return new Vector3(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize()
  }

  private down(e: PointerEvent) {
    if (e.button > 0) return
    // 커서를 가둔 동안 붙잡으면 오류가 난다
    if (!this.looking) this.el.setPointerCapture(e.pointerId)
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.fingers.size === 1) this.moved = 0
    else this.moved = 1e3
  }

  private up(e: PointerEvent) {
    if (!this.fingers.delete(e.pointerId) || this.moved > 8) return
    const quick = e.timeStamp - this.lastTap.t < 380
    // 첫 번째 누름이 커서를 가두었으면 두 번째도 처음 누른 자리를 가리킨다
    const fresh = this.looking && quick && performance.now() - this.lookedAt < 380
    const { x, y } = fresh ? this.lastTap : this.aim(e)
    if (quick && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 28) {
      this.lastTap.t = -1e9
      this.onUserInput?.()
      this.onDoubleTap?.(x, y)
      return
    }
    this.lastTap = { t: e.timeStamp, x, y }
    if (e.pointerType === 'mouse' && !this.looking && this.canLook) this.startLook()
    else this.onTap?.(x, y)
  }

  private move(e: PointerEvent) {
    if (this.looking) {
      // 가두는 순간 큰 값이 한 번 튀는 브라우저가 있다. 이동과 투어는 멈추지 않는다(키를 누르거나 눌러야 넘겨받는다)
      if (!this.enabled || Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return
      const k = LOOK * this.prefs.sensitivity
      this.wantYaw -= e.movementX * k
      this.wantPitch = MathUtils.clamp(this.wantPitch - e.movementY * k * (this.prefs.invert ? -1 : 1), -1.5, 1.5)
      return
    }
    const f = this.fingers.get(e.pointerId)
    if (!f) return
    const dx = e.clientX - f.x
    const dy = e.clientY - f.y
    this.moved += Math.hypot(dx, dy)
    // 두 번 누르는 사이의 손떨림으로 투어가 멈추지 않게 조금 끌었을 때부터 받는다
    if (this.moved < 4) return
    this.onUserInput?.()
    if (this.fingers.size === 1) this.drag(dx, dy)
    else this.pinch(e.pointerId, f, e)
    f.x = e.clientX
    f.y = e.clientY
  }

  private drag(dx: number, dy: number) {
    // 잡은 자리가 손가락을 따라오는 비율의 1.3배
    const k = ((this.camera.fov * Math.PI) / 180 / this.el.clientHeight) * 1.3 * this.prefs.sensitivity
    this.wantYaw += dx * k
    this.wantPitch = MathUtils.clamp(this.wantPitch + dy * k, -1.5, 1.5)
  }

  private pinch(id: number, from: Finger, to: PointerEvent) {
    const other = [...this.fingers].find(([k]) => k !== id)?.[1]
    if (!other) return
    const before = Math.hypot(from.x - other.x, from.y - other.y)
    const after = Math.hypot(to.clientX - other.x, to.clientY - other.y)
    const size = this.el.clientHeight
    this.zoomDir.copy(this.ray((to.clientX + other.x) / 2, (to.clientY + other.y) / 2))
    this.zoom = MathUtils.clamp(this.zoom + ((after - before) / size) * 14, -8, 8)
    this.pan.x -= ((to.clientX - from.x) / size) * 9
    this.pan.y += ((to.clientY - from.y) / size) * 9
  }
}
