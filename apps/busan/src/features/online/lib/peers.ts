import {
  CapsuleGeometry,
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  type PerspectiveCamera,
  type Scene,
} from 'three/webgpu'
import type { Peer } from './live'
import { hueOf, nameOf } from './names'

const EYE = 1.7
/** 이 거리(m)보다 멀면 작아지지 않게 키운다. 하늘에서도 어디 있는지 보인다 */
const NEAR = 60

interface Figure {
  root: Group
  /** 왼다리, 오른다리, 오른팔, 왼팔 */
  limbs: Group[]
  /** 걸어온 거리(m). 걸음의 박자가 된다 */
  stride: number
  free(): void
}

const labelOf = (id: number) => {
  const c = document.createElement('canvas')
  c.width = 320
  c.height = 80
  const g = c.getContext('2d')!
  g.fillStyle = 'rgb(10 26 34 / 0.78)'
  g.beginPath()
  g.roundRect(4, 4, 312, 72, 36)
  g.fill()
  g.fillStyle = `hsl(${hueOf(id)} 80% 74%)`
  g.font = '600 38px system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(nameOf(id), 160, 42)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

/** 함께 보는 사람들의 모습. 받은 자리 사이를 부드럽게 잇는다 */
export class Peers {
  private figures = new Map<number, Figure>()
  private torso = new CapsuleGeometry(0.19, 0.32, 6, 14)
  private leg = new CapsuleGeometry(0.075, 0.7, 4, 10)
  private arm = new CapsuleGeometry(0.052, 0.48, 4, 10)
  private head = new SphereGeometry(0.125, 18, 12)

  constructor(private scene: Scene) {}

  update(peers: ReadonlyMap<number, Peer>, camera: PerspectiveCamera, dt: number) {
    for (const [id, f] of this.figures)
      if (!peers.has(id)) {
        f.free()
        this.figures.delete(id)
      }
    const k = 1 - Math.exp(-dt * 8)
    for (const { id, place: p } of peers.values()) {
      const f = this.figures.get(id) ?? this.add(id, p)
      const at = f.root.position
      const y = p.y - EYE
      const [x0, z0] = [at.x, at.z]
      // 순간 이동한 사람은 도시를 가로질러 미끄러지지 않고 바로 그 자리에 선다
      if (Math.hypot(p.x - at.x, y - at.y, p.z - at.z) > 400) at.set(p.x, y, p.z)
      else at.set(at.x + (p.x - at.x) * k, at.y + (y - at.y) * k, at.z + (p.z - at.z) * k)
      const gone = Math.hypot(at.x - x0, at.z - z0)
      const pace = p.walking ? Math.min(1, gone / Math.max(dt, 1e-3) / 3) : 0
      f.stride += Math.min(gone, 0.2)
      const swing = Math.sin(f.stride * 3.2) * 0.6 * pace
      f.limbs.forEach((l, i) => (l.rotation.x = i % 2 ? -swing : swing))
      const d = p.yaw - f.root.rotation.y
      f.root.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * k
      const far = camera.position.distanceTo(at)
      f.root.scale.setScalar(Math.max(1, far / NEAR))
      // 코앞에 겹쳐 선 사람이 화면을 다 가리지 않게 한다
      f.root.visible = far > 1.2
    }
  }

  private add(id: number, p: Peer['place']): Figure {
    const shirt = new MeshStandardMaterial({ color: new Color().setHSL(hueOf(id) / 360, 0.8, 0.3), roughness: 0.8 })
    const trousers = new MeshStandardMaterial({ color: '#1d2733', roughness: 0.85 })
    const skin = new MeshStandardMaterial({ color: '#b98560', roughness: 0.7 })
    const hair = new MeshStandardMaterial({ color: '#15110e', roughness: 0.9 })
    const map = labelOf(id)
    const paper = new SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })
    const root = new Group()
    root.name = 'peer'
    const torso = new Mesh(this.torso, shirt)
    torso.position.y = 1.12
    torso.scale.z = 0.62
    const head = new Mesh(this.head, skin)
    head.position.y = 1.58
    const cap = new Mesh(this.head, hair)
    cap.position.set(0, 1.62, 0.025)
    cap.scale.set(1.06, 0.95, 1.02)
    // 팔과 다리는 어깨와 골반에서 흔들린다
    const limb = (geometry: CapsuleGeometry, material: MeshStandardMaterial, x: number, y: number, drop: number) => {
      const joint = new Group()
      joint.position.set(x, y, 0)
      const m = new Mesh(geometry, material)
      m.position.y = -drop
      joint.add(m)
      root.add(joint)
      return joint
    }
    const limbs = [
      limb(this.leg, trousers, -0.1, 0.86, 0.42),
      limb(this.leg, trousers, 0.1, 0.86, 0.42),
      limb(this.arm, shirt, 0.22, 1.36, 0.28),
      limb(this.arm, shirt, -0.22, 1.36, 0.28),
    ]
    const label = new Sprite(paper)
    label.position.y = 2
    label.scale.set(0.88, 0.22, 1)
    root.add(torso, head, cap, label)
    root.traverse((o) => (o.frustumCulled = false))
    root.position.set(p.x, p.y - EYE, p.z)
    root.rotation.y = p.yaw
    this.scene.add(root)
    const free = () => {
      this.scene.remove(root)
      for (const m of [shirt, trousers, skin, hair, paper, map]) m.dispose()
    }
    const f = { root, limbs, stride: 0, free }
    this.figures.set(id, f)
    return f
  }
}
