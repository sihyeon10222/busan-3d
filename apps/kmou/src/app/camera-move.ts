import { Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu'

/** 카메라를 한 자리에서 다른 자리로 부드럽게 옮긴다. 가는 동안 update가 true를 돌려준다. */
export class CameraMove {
  private from = { p: new Vector3(), q: new Quaternion() }
  private to = { p: new Vector3(), q: new Quaternion() }
  private t = 1
  private seconds = 1
  private done: (() => void) | null = null

  constructor(private camera: PerspectiveCamera) {}

  get moving() {
    return this.t < 1
  }

  /** eye에서 at을 보는 자리로 간다. 먼 곳일수록 오래 걸린다(1.2~3.2초). */
  go(eye: Vector3, at: Vector3, done?: () => void) {
    this.from.p.copy(this.camera.position)
    this.from.q.copy(this.camera.quaternion)
    this.to.p.copy(eye)
    const keep = this.camera.position.clone()
    this.camera.position.copy(eye)
    this.camera.lookAt(at)
    this.to.q.copy(this.camera.quaternion)
    this.camera.position.copy(keep)
    this.camera.quaternion.copy(this.from.q)
    this.seconds = Math.min(3.2, 1.2 + this.from.p.distanceTo(eye) / 500)
    this.t = 0
    this.done = done ?? null
  }

  cancel() {
    this.t = 1
    this.done = null
  }

  update(dt: number) {
    if (this.t >= 1) return false
    this.t = Math.min(1, this.t + dt / this.seconds)
    const k = this.t * this.t * (3 - 2 * this.t)
    this.camera.position.lerpVectors(this.from.p, this.to.p, k)
    // 가는 길이 멀면 가운데에서 살짝 떠올라 건물 위로 넘어간다
    this.camera.position.y += Math.sin(Math.PI * k) * Math.min(60, this.from.p.distanceTo(this.to.p) * 0.12)
    this.camera.quaternion.slerpQuaternions(this.from.q, this.to.q, k)
    if (this.t >= 1) {
      this.done?.()
      this.done = null
    }
    return true
  }
}
