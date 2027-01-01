import {
  BufferAttribute,
  CustomBlending,
  DstColorFactor,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  NormalBlending,
  OneFactor,
  Sphere,
  Vector3,
} from 'three/webgpu'
import { movedPosition } from '../../../shared/tsl/motion'
import { abs, attribute, cos, float, max, positionGeometry, saturate, sin, smoothstep, varying, vec3, type N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'

const STRIDE = 8

/** 길바닥에 눕힌 네모들. 한 번에 그린다. */
class GroundQuads {
  readonly mesh: Mesh
  private geo = new InstancedBufferGeometry()
  private buffer: InstancedInterleavedBuffer
  private n = 0

  constructor(
    material: MeshBasicNodeMaterial,
    private cap: number,
    order: number,
  ) {
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1]), 3))
    this.geo.setIndex([0, 1, 2, 0, 2, 3])
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.buffer = new InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE)
    this.buffer.setUsage(DynamicDrawUsage)
    this.geo.setAttribute('iNow', new InterleavedBufferAttribute(this.buffer, 4, 0))
    this.geo.setAttribute('iShape', new InterleavedBufferAttribute(this.buffer, 4, 4))
    this.mesh = new Mesh(this.geo, material)
    this.mesh.name = material.name
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.renderOrder = order
    this.mesh.visible = false
  }

  begin() {
    this.n = 0
  }

  /** 가운데 자리와 방위, 길이와 폭의 절반, 기울기, 세기 */
  push(x: number, y: number, z: number, yaw: number, half: number, wide: number, pitch: number, power: number) {
    if (this.n >= this.cap) return
    const d = this.buffer.array as Float32Array
    let o = this.n++ * STRIDE
    d[o++] = x
    d[o++] = y
    d[o++] = z
    d[o++] = yaw
    d[o++] = half
    d[o++] = wide
    d[o++] = pitch
    d[o] = power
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

const lay = (lift: number) => {
  const at = attribute('iNow', 'vec4')
  const s = attribute('iShape', 'vec4')
  const x = positionGeometry.x.mul(s.x)
  const z = positionGeometry.z.mul(s.y)
  const flat = x.mul(cos(s.z))
  return movedPosition(vec3(flat.mul(cos(at.w)).add(z.mul(sin(at.w))), x.mul(sin(s.z)).add(lift), z.mul(cos(at.w)).sub(flat.mul(sin(at.w)))).add(at.xyz))
}

/** 차 밑의 짙은 그늘. 하늘빛은 구운 값이라 움직이는 차가 가린 몫이 없고, 이것이 없으면 그늘진 길에서 차가 떠 보인다. */
export const createShadowBlobs = () => {
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  })
  m.name = 'car-blob-decal'
  m.positionNode = lay(0.035)
  const p = varying(positionGeometry.xz)
  const s = varying(attribute('iShape', 'vec4'))
  // 가장자리에서 잰 거리(m)로 흐려 차의 크기와 상관없이 같은 너비로 번진다. 폭은 바깥으로 0.45m 넉넉히 잡혀 있다
  const ex = abs(p.x).oneMinus().mul(s.x)
  const ez = abs(p.y).oneMinus().mul(s.y)
  m.colorNode = vec3(0)
  m.opacityNode = saturate(
    smoothstep(0, 0.75, ex)
      .mul(smoothstep(0, 0.8, ez))
      .mul(0.8),
  ).mul(s.w)
  return new GroundQuads(m, 3000, 3)
}

/** 전조등이 앞길에 떨어뜨리는 빛. 두 줄기가 갈라졌다가 앞에서 합쳐진다. */
export const createLightPools = () => {
  // 바탕에 곱해 더한다(바탕 x (1 + 빛)). 그냥 더하면 아스팔트의 결과 차선이 허옇게 묻힌다
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: DstColorFactor,
    blendDst: OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  })
  m.name = 'car-pool-decal'
  m.positionNode = lay(0.1)
  const p = varying(positionGeometry.xz)
  const s = varying(attribute('iShape', 'vec4'))
  const x: N = p.x.mul(0.5).add(0.5)
  const beam = (c: number) => {
    const w = x.mul(0.42).add(0.16)
    const q = p.y.sub(float(c).mul(x.mul(0.35).add(0.75))).div(w)
    return q.mul(q).negate().exp()
  }
  const along = smoothstep(0, 0.12, x).mul(smoothstep(1, 0.18, x).pow(1.6))
  const edge = smoothstep(1, 0.7, abs(p.y))
  m.colorNode = vec3(1, 0.87, 0.68)
    .mul(max(beam(-0.32), beam(0.32)))
    .mul(along)
    .mul(edge)
    .mul(s.w)
    .mul(2.6)
    .mul(smoothstep(0.3, 1, world.night))
  return new GroundQuads(m, 240, 4)
}
