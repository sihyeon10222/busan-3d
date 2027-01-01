import {
  AdditiveBlending,
  BufferAttribute,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  Sphere,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu'
import { hash3 } from '../../../shared/tsl/math'
import {
  Fn,
  attribute,
  cross,
  exp,
  float,
  floor,
  fwidth,
  max,
  mix,
  modelWorldMatrix,
  positionPrevious,
  smoothstep,
  uint,
  uniform,
  uv,
  uvec3,
  varying,
  vec3,
  vec4,
} from '../../../shared/tsl/tsl'
import { lampsOn, nightFx, world } from '../../../shared/tsl/world'
import { BLOCK, SEGMENT, laneSegments, type Lanes } from './lane-segments'

/** 빛줄기가 나타나는 거리(m). 그 안에서는 traffic 기능이 차와 등을 하나씩 그린다 */
const NEAR = [260, 900]
/** 줄기의 폭의 절반(m)과 가장 좁은 폭의 절반(화소) */
const HALF = 0.85
const MIN_PIXELS = 0.8
/** 등이 노면에서 떠 있는 높이(m) */
const RISE = 0.8
/** 화면에서의 밝기(노출을 곱한 뒤의 선형값): 마주 오는 전조등, 멀어지는 미등 */
const HEAD = 2.8
const TAIL = 2.4
/** 차 한 대가 남기는 빛 자국의 길이(m, 가우스의 폭). 길게 노출한 사진처럼 앞뒤로 늘어난다 */
const SMEAR = 9
/** 차가 흐르는 속도(m/s) */
const FLOW = 13

/**
 * 큰길을 흐르는 차의 빛줄기. 먼 거리에서는 차 하나하나의 등이 화소보다 작아 사라지고, 큰길이 빛의 강으로 읽히지 않는다.
 * 차로를 따라 가는 띠를 놓고 그 위로 차의 자리를 흘린다. 다가오는 차로는 흰 전조등, 멀어지는 차로는 붉은 미등이다.
 * 차 사이가 화소보다 좁아지면 평균 밝기의 이어진 줄이 된다.
 */
export class CarStreaks {
  readonly group = new Group()
  /** 구간의 수와 GPU에 올린 크기(MB) */
  readonly stats = { segments: 0, megabytes: 0 }
  private clock = uniform(0)
  private eye = uniform(new Vector3())
  private pixel = uniform(0.001)
  private size = new Vector2()

  constructor(lanes: Lanes) {
    // 바다의 반사 그림은 이름이 night로 시작하는 것을 그리지 않는다(sea/lib/mirror.ts)
    this.group.name = 'night-streaks'
    const material = this.createMaterial()
    const quad = new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)
    const corner = new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)
    for (const b of laneSegments(lanes)) {
      const g = new InstancedBufferGeometry()
      const buffer = new InstancedInterleavedBuffer(b.data, SEGMENT)
      g.setAttribute('position', quad)
      g.setAttribute('uv', corner)
      g.setAttribute('iFrom', new InterleavedBufferAttribute(buffer, 4, 0))
      g.setAttribute('iTo', new InterleavedBufferAttribute(buffer, 4, 4))
      g.setAttribute('iLane', new InterleavedBufferAttribute(buffer, 2, 8))
      g.setIndex([0, 1, 2, 0, 2, 3])
      g.instanceCount = b.count
      const mid = (b.low + b.high) / 2
      g.boundingSphere = new Sphere(new Vector3(BLOCK / 2, mid, BLOCK / 2), Math.hypot(BLOCK * 0.7072, (b.high - b.low) / 2) + 100)
      const m = new Mesh(g, material)
      m.name = 'night-streaks'
      m.position.set(b.x, 0, b.z)
      m.matrixAutoUpdate = false
      m.updateMatrix()
      m.renderOrder = 29
      this.group.add(m)
      this.stats.segments += b.count
      this.stats.megabytes += b.data.byteLength / 1048576
    }
  }

  private createMaterial() {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending })
    m.name = 'night-streaks'
    const from = attribute('iFrom', 'vec4')
    const to = attribute('iTo', 'vec4')
    const lane = attribute('iLane', 'vec2')
    const corner = attribute('position', 'vec3')
    const local = mix(from.xyz, to.xyz, corner.x).add(vec3(0, RISE, 0))
    const at = modelWorldMatrix.mul(vec4(local, 1)).xyz
    const view = this.eye.sub(at)
    const dist = view.length()
    const toEye = view.div(dist.max(0.01))
    const run = to.xyz.sub(from.xyz).normalize()
    const half = max(float(HALF), dist.mul(this.pixel).mul(MIN_PIXELS))
    m.positionNode = Fn(() => {
      const across = cross(toEye, run)
        .add(vec3(0, 1e-4, 0))
        .normalize()
      const p = local.add(across.mul(corner.y.mul(half))).toVar()
      positionPrevious.assign(p)
      return p
    })()
    const facing = run.dot(toEye)
    // 등은 앞뒤로만 비춘다. 옆에서 보면 노면에 떨어진 빛만 남는다
    const head = smoothstep(-0.12, 0.45, facing)
    const tail = smoothstep(-0.12, 0.45, facing.negate())
    const color = varying(
      vec3(1, 0.62, 0.26)
        .mul(head.mul(HEAD))
        .add(vec3(1, 0.075, 0.02).mul(tail.mul(TAIL)))
        .add(vec3(1, 0.55, 0.2).mul(0.12))
        // 넓힌 만큼 옅게 하되 다 옅게 하지는 않는다. 다 옅게 하면 먼 큰길이 다시 사라진다
        .mul(float(HALF).div(half).pow(0.45))
        .mul(smoothstep(NEAR[0], NEAR[1], dist))
        .mul(lampsOn.min(1).mul(nightFx.streaks).div(world.exposure)),
    )
    const s = varying(mix(from.w, to.w, corner.x))
    const gap = varying(lane.x.mul(0.8).clamp(24, 90)).setInterpolation('flat')
    const salt = varying(lane.y).setInterpolation('flat')
    const cars = Fn(() => {
      const x = s.sub(this.clock.mul(FLOW)).div(gap).add(4096).toVar()
      const cell = floor(x).toVar()
      const h = hash3(uvec3(uint(cell), uint(salt.mul(65535)), uint(71))).toVar()
      const off = x.sub(cell).sub(h.x.mul(0.4).add(0.3)).mul(gap).div(SMEAR)
      const one = exp(off.mul(off).negate()).mul(smoothstep(0.15, 0.3, h.y).mul(h.z.mul(0.7).add(0.65)))
      // 자국 하나의 평균: 폭 x 루트 파이 ÷ 간격 x 켜진 몫(0.78)
      const mean = float(SMEAR * 1.7725 * 0.78).div(gap)
      return mix(one, mean, smoothstep(0.25, 0.8, fwidth(x)))
    })()
    const v = uv().y.sub(0.5).mul(2)
    m.colorNode = vec4(color.mul(cars).mul(exp(v.mul(v).mul(-3))), 1)
    return m
  }

  update(dt: number, renderer: WebGPURenderer, camera: PerspectiveCamera) {
    this.group.visible = world.night.value > 0.25 && nightFx.streaks.value > 0
    if (!this.group.visible) return
    // 셰이더의 난수 칸이 0 아래로 내려가지 않게 되감는다
    this.clock.value = (this.clock.value + dt) % 3600
    ;(this.eye.value as Vector3).copy(camera.position)
    const h = renderer.getDrawingBufferSize(this.size).y
    this.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, h)
  }
}
