import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Sphere,
  Vector3,
  type BufferGeometry,
  type PerspectiveCamera,
} from 'three/webgpu'
import { NO_TILT } from '../../../shared/scene/instance-field'
import { attribute, cos, float, normalLocal, positionGeometry, sin, transformNormalToView, varying, vec3, type N } from '../../../shared/tsl/tsl'
import { createPropMaterial } from './prop-material'
import { RopeLine, type Rope } from './rope-line'

/** 줄이 도는 속도(m/s). 실제 해상 케이블카의 운행 속도 */
const SPEED = 5
/** 이보다 멀면(m) 2화소가 안 되어 그리지 않는다 */
const REACH = 5200

/** 줄을 따라 도는 곤돌라. 쉰 대쯤이라 자리는 CPU가 프레임마다 적는다. */
export class Gondolas {
  readonly mesh: Mesh
  private lines: RopeLine[]
  private now: InstancedBufferAttribute
  private before: InstancedBufferAttribute
  private travelled = 0
  private mid = new Vector3()

  constructor(ropes: Rope[], shape: BufferGeometry) {
    this.lines = ropes.map((r) => new RopeLine(r))
    const n = this.lines.reduce((sum, l) => sum + l.count, 0)
    const g = new InstancedBufferGeometry()
    g.index = shape.index
    for (const [k, a] of Object.entries(shape.attributes)) g.setAttribute(k, a as BufferAttribute)
    this.now = new InstancedBufferAttribute(new Float32Array(n * 4), 4)
    this.before = new InstancedBufferAttribute(new Float32Array(n * 4), 4)
    for (const a of [this.now, this.before]) a.setUsage(DynamicDrawUsage)
    const color = new Uint8Array(n * 4)
    let i = 0
    for (const l of this.lines) for (let k = 0; k < l.count; k++) color.set(l.rope.colors[(k * 5) % l.rope.colors.length] ?? [255, 255, 255], i++ * 4)
    g.setAttribute('iPos', this.now)
    g.setAttribute('iBefore', this.before)
    g.setAttribute('iColor', new InstancedBufferAttribute(color, 4, true))
    g.setAttribute(
      'iScale',
      new InstancedBufferAttribute(
        new Float32Array(n * 4).map((_, j) => (j % 4 === 3 ? NO_TILT : 1)),
        4,
      ),
    )
    g.instanceCount = n
    g.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.move(0)
    this.move(0)
    for (let j = 0; j < n; j++) this.mid.add(new Vector3().fromArray(this.now.array, j * 4).divideScalar(n))
    this.mesh = new Mesh(g, createPropMaterial(transform(), 'gondolas'))
    this.mesh.name = 'gondolas'
    this.mesh.frustumCulled = false
    this.mesh.castShadow = false
    this.mesh.receiveShadow = true
    this.mesh.matrixAutoUpdate = false
  }

  private move(metres: number) {
    this.travelled += metres
    ;(this.before.array as Float32Array).set(this.now.array)
    let i = 0
    for (const l of this.lines) for (let k = 0; k < l.count; k++) l.place(k, this.travelled, this.now.array as Float32Array, i++ * 4)
    this.now.needsUpdate = true
    this.before.needsUpdate = true
  }

  /** dt = 이번 프레임에 흐른 시간(초). 멈춘 화면에서는 0 */
  update(camera: PerspectiveCamera, dt: number) {
    this.mesh.visible = camera.position.distanceTo(this.mid) < REACH
    if (this.mesh.visible) this.move(dt * SPEED)
  }
}

const transform = () => {
  const at = (p: N): N => {
    const g = positionGeometry
    return vec3(g.x.mul(cos(p.w)).add(g.z.mul(sin(p.w))), g.y, g.z.mul(cos(p.w)).sub(g.x.mul(sin(p.w)))).add(p.xyz)
  }
  const now = attribute('iPos', 'vec4')
  const n = normalLocal
  const color = attribute('iColor', 'vec4')
  return {
    position: at(now),
    before: at(attribute('iBefore', 'vec4')),
    normal: transformNormalToView(varying(vec3(n.x.mul(cos(now.w)).add(n.z.mul(sin(now.w))), n.y, n.z.mul(cos(now.w)).sub(n.x.mul(sin(now.w))))).normalize()),
    color: varying(color.rgb.mul(color.rgb)),
    random: float(0.5),
  }
}
