import {
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  Sphere,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type Material,
} from 'three/webgpu'
import { attribute, cos, normalLocal, positionGeometry, sin, transformNormalToView, varying, vec3, type N } from '../tsl/tsl'
import { movedPosition } from '../tsl/motion'

/** 인스턴스마다의 값: 지금 자리와 방위 / 이전 프레임의 자리와 방위 / 앞뒤 기울기, 옆 기울기, 배율, 여벌 / 색(선형)과 여벌 */
const FIELDS = ['iNow', 'iOld', 'iPose', 'iTint']

/**
 * 움직이는 것(차, 배, 갈매기, 사람)의 형상 하나를 매 프레임 다시 채워 그린다. 자리가 바뀌지 않는 것은 InstanceField가 맡는다.
 * 이전 프레임의 자리를 함께 넘겨야 시간 누적 안티에일리어싱이 잔상을 남기지 않는다.
 * 값들을 버퍼 하나에 섞어 담는다. WebGPU의 정점 버퍼는 여덟 개까지라 따로 두면 형상의 속성과 함께 넘친다.
 */
export class MovingBatch {
  readonly mesh: Mesh
  count = 0
  private geo = new InstancedBufferGeometry()
  private buffer!: InstancedInterleavedBuffer
  private data!: Float32Array
  private stride: number
  private cap = 0
  private names: string[]
  private textured: boolean

  /** extra = 네 값짜리 속성을 더 싣는다(이름). push의 more에 차례로 준다 */
  constructor(shape: BufferGeometry, material: Material, o: { name: string; cast?: boolean; extra?: string[] }) {
    this.names = [...FIELDS, ...(o.extra ?? [])]
    this.stride = this.names.length * 4
    this.textured = 'uv' in shape.attributes
    this.geo.index = shape.index
    for (const [k, v] of Object.entries(shape.attributes)) this.geo.setAttribute(k, v as BufferAttribute)
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.geo.instanceCount = 0
    this.reserve(16)
    this.mesh = new Mesh(this.geo, material)
    this.mesh.name = o.name
    this.mesh.frustumCulled = false
    this.mesh.castShadow = !!o.cast
    this.mesh.receiveShadow = true
    this.mesh.matrixAutoUpdate = false
    this.mesh.visible = false
  }

  private reserve(n: number) {
    if (n <= this.cap) return
    const old = this.data
    this.cap = Math.max(n, this.cap * 2)
    this.data = new Float32Array(this.cap * this.stride)
    if (old) this.data.set(old)
    this.buffer = new InstancedInterleavedBuffer(this.data, this.stride, 1)
    this.buffer.setUsage(DynamicDrawUsage)
    this.names.forEach((name, i) => this.geo.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4)))
    // 하늘빛 노드가 쓰지도 않을 uv를 찾아 경고를 낸다. 그림이 없는 원형이면 이 버퍼의 앞 두 값을 대신 물린다(버퍼가 늘지 않는다)
    if (!this.textured) this.geo.setAttribute('uv', new InterleavedBufferAttribute(this.buffer, 2, 0))
  }

  begin() {
    this.count = 0
  }

  /** now, old = x, y, z, 방위. pose = 앞뒤 기울기, 옆 기울기, 배율, 여벌 */
  push(now: ArrayLike<number>, old: ArrayLike<number>, pose: ArrayLike<number>, tint: ArrayLike<number>, ...more: ArrayLike<number>[]) {
    this.reserve(this.count + 1)
    let o = this.count++ * this.stride
    for (const part of [now, old, pose, tint, ...more]) {
      for (let k = 0; k < 4; k++) this.data[o + k] = part[k]
      o += 4
    }
  }

  end() {
    this.geo.instanceCount = this.count
    this.mesh.visible = this.count > 0
    if (!this.count) return
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0, this.count * this.stride)
    this.buffer.needsUpdate = true
  }
}

/** 앞(+x)을 들고(pitch) 옆으로 기울인(roll) 뒤 세로축으로 돌린다 */
export const turned = (v: N, yaw: N, pitch: N, roll: N): N => {
  const y0 = v.y.mul(cos(roll)).sub(v.z.mul(sin(roll)))
  const z = v.z.mul(cos(roll)).add(v.y.mul(sin(roll)))
  const x = v.x.mul(cos(pitch)).sub(y0.mul(sin(pitch)))
  const y = v.x.mul(sin(pitch)).add(y0.mul(cos(pitch)))
  return vec3(x.mul(cos(yaw)).add(z.mul(sin(yaw))), y, z.mul(cos(yaw)).sub(x.mul(sin(yaw))))
}

/** 움직이는 인스턴스의 자리와 법선. shape를 주면 원형의 정점을 먼저 바꾼다(바퀴, 날갯짓): shape(0) = 지금, shape(1) = 이전 프레임 */
export const movingTransform = (shape: (before: 0 | 1) => N = () => positionGeometry, normal: N = normalLocal) => {
  const now = attribute('iNow', 'vec4')
  const old = attribute('iOld', 'vec4')
  const pose = attribute('iPose', 'vec4')
  const at = (p: N, before: 0 | 1): N => turned(shape(before).mul(pose.z), p.w, pose.x, pose.y).add(p.xyz)
  return {
    position: movedPosition(at(now, 0), at(old, 1)),
    normal: transformNormalToView(varying(turned(normal, now.w, pose.x, pose.y))).normalize(),
    /** 인스턴스마다의 색과 여벌 값 */
    tint: varying(attribute('iTint', 'vec4')),
    pose,
  }
}
