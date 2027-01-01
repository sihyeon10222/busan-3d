import { CatmullRomCurve3, Vector3, type PerspectiveCamera } from 'three/webgpu'

/** 둘러볼 곳 하나: 이름, 자리, 지붕의 높이 */
export interface TourStop {
  id: string
  name: string
  x: number
  z: number
  top: number
}

/** 둘러보는 차례(시설 번호). 실습선부두에서 시작해 캠퍼스를 한 바퀴 돌고 언덕 쪽 생활관으로 간다 */
export const ROUTE = ['B1', 'B3', 'A3', 'A11', 'A5', 'A8', 'C1', 'D1', 'D5', 'D6', 'E2']
/** 날아가는 빠르기(m/s) */
const SPEED = 24

/**
 * 자동으로 둘러보기. 건물마다 비스듬히 내려다보며 반의반 바퀴를 돌고 다음 건물로 미끄러져 간다.
 * 카메라가 지나는 길과 바라보는 점을 각각 부드러운 곡선으로 잇는다.
 */
export class Tour {
  active = false
  private eye: CatmullRomCurve3 | null = null
  private at: CatmullRomCurve3 | null = null
  private names: string[] = []
  private u = 0
  private length = 1

  constructor(private camera: PerspectiveCamera) {}

  start(stops: TourStop[], groundAt: (x: number, z: number) => number) {
    const list = ROUTE.map((id) => stops.find((s) => s.id === id)).filter((s): s is TourStop => !!s)
    if (list.length < 2) return false
    const eyes = [this.camera.position.clone()]
    const looks = [this.camera.getWorldDirection(new Vector3()).multiplyScalar(120).add(this.camera.position)]
    this.names = ['']
    let from = this.camera.position
    for (const s of list) {
      const base = groundAt(s.x, s.z)
      const h = Math.max(8, s.top - base)
      const r = Math.min(150, Math.max(70, h * 2.2 + 50))
      const y = base + h * 1.15 + 22
      // 오던 쪽에서 다가가 왼쪽으로 60도 돈다
      const a0 = Math.atan2(from.z - s.z, from.x - s.x)
      for (const a of [a0, a0 + Math.PI / 3]) {
        eyes.push(new Vector3(s.x + Math.cos(a) * r, y, s.z + Math.sin(a) * r))
        looks.push(new Vector3(s.x, base + h * 0.5, s.z))
        this.names.push(s.name)
      }
      from = eyes[eyes.length - 1]
    }
    this.eye = new CatmullRomCurve3(eyes, false, 'centripetal')
    this.at = new CatmullRomCurve3(looks, false, 'centripetal')
    this.length = this.eye.getLength()
    this.u = 0
    this.active = true
    return true
  }

  stop() {
    this.active = false
  }

  /** 길의 어디까지 왔는가(0~1) */
  get progress() {
    return this.u
  }

  /** 길의 중간(0~1)부터 이어서 난다. 시험이 길을 여러 구간으로 나눠 동시에 돌리는 데 쓴다 */
  seek(u: number) {
    this.u = Math.min(1, Math.max(0, u))
  }

  /** 한 프레임 나아간다. 지금 보는 곳의 이름을 돌려준다(끝나면 null). */
  update(dt: number): string | null {
    if (!this.active || !this.eye || !this.at) return null
    // 처음과 끝에서는 천천히
    const edge = Math.min(1, this.u * this.length * 0.02 + 0.15, (1 - this.u) * this.length * 0.02 + 0.15)
    this.u = Math.min(1, this.u + (SPEED * edge * dt) / this.length)
    this.camera.position.copy(this.eye.getPointAt(this.u))
    // 바라보는 점은 같은 매듭 사이를 같은 비율로 간다(길이가 달라 호의 길이로 맞추면 어긋난다)
    this.camera.lookAt(this.at.getPoint(this.eye.getUtoTmapping(this.u, 0)))
    if (this.u >= 1) {
      this.active = false
      return null
    }
    const k = this.eye.getUtoTmapping(this.u, 0) * (this.names.length - 1)
    return this.names[Math.round(k)] || this.names[Math.ceil(k)] || ''
  }
}
