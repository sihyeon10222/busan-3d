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

/** 한 대의 값 16개: 지금 자리와 방위 / 이전 자리와 방위 / 기울기, 굴러간 거리, 조향, 보이는 몫 / 색, 표시 */
const STRIDE = 16
/** 한 대의 표시(더한 값). parked = 세워 둔 차라 등을 모두 끈다 */
export const FLAG = { brake: 1, parked: 2 }

/** 원형 하나의 단계 하나를 매 프레임 다시 채워 그린다. 값은 버퍼 하나에 이어 붙여 한 번에 올린다. */
export class VehicleStream {
  readonly mesh: Mesh
  private geo = new InstancedBufferGeometry()
  private buffer!: InstancedInterleavedBuffer
  private data!: Float32Array
  private cap = 0
  n = 0

  constructor(shape: BufferGeometry, material: Material, name: string, cast: boolean, cap = 32) {
    this.geo.index = shape.index
    for (const [k, v] of Object.entries(shape.attributes)) this.geo.setAttribute(k, v as BufferAttribute)
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.grow(cap)
    this.mesh = new Mesh(this.geo, material)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    this.mesh.castShadow = cast
    this.mesh.receiveShadow = true
    this.mesh.matrixAutoUpdate = false
    this.mesh.visible = false
  }

  private grow(cap: number) {
    const keep = this.data
    this.cap = cap
    this.data = new Float32Array(cap * STRIDE)
    if (keep) this.data.set(keep)
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE)
    this.buffer.setUsage(DynamicDrawUsage)
    for (const [i, k] of ['iNow', 'iOld', 'iPose', 'iPaint'].entries()) this.geo.setAttribute(k, new InterleavedBufferAttribute(this.buffer, 4, i * 4))
  }

  begin() {
    this.n = 0
  }

  /** now·old = x, y, z, 방위 */
  push(now: ArrayLike<number>, old: ArrayLike<number>, pitch: number, roll: number, steer: number, show: number, color: ArrayLike<number>, flags: number) {
    if (this.n >= this.cap) this.grow(this.cap * 2)
    const d = this.data
    let o = this.n++ * STRIDE
    d[o++] = now[0]
    d[o++] = now[1]
    d[o++] = now[2]
    d[o++] = now[3]
    d[o++] = old[0]
    d[o++] = old[1]
    d[o++] = old[2]
    d[o++] = old[3]
    d[o++] = pitch
    d[o++] = roll
    d[o++] = steer
    d[o++] = show
    d[o++] = color[0]
    d[o++] = color[1]
    d[o++] = color[2]
    d[o] = flags
  }

  end() {
    this.mesh.visible = this.n > 0
    this.geo.instanceCount = this.n
    if (!this.n) return
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0, this.n * STRIDE)
    this.buffer.needsUpdate = true
  }
}
