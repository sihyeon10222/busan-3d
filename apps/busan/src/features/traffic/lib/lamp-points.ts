import {
  AdditiveBlending,
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  Sphere,
  Vector3,
} from 'three/webgpu'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  attribute,
  cameraPosition,
  cos,
  cross,
  exp,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  uv,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { SHINE, overRoad, shineAtNight } from '../../../shared/tsl/reflective'
import { cityUv, maps, nightFx, paved, world } from '../../../shared/tsl/world'

/** 이 거리(m)까지는 등을 좌우 따로, 그 밖에서는 차마다 하나로 그린다 */
export const PAIR_UNTIL = 90

/** 먼 등의 화면 밝기 상한(앞, 뒤). 노출이 큰 밤에 그대로 두면 큰길이 흰 띠 하나로 뭉쳐 차의 빛줄기 색이 묻힌다 */
const FAR_FRONT = 3
const FAR_BACK = 3.2
/** 등의 평균 높이(m) */
const LAMP_HEIGHT = 0.72
/** 노면에 비친 줄. 뜻은 night/lib/glint-values.ts와 같다. tail = 미등의 밝기 배율 */
const STREAK = { stretch: [7, 0.12], half: 0.13, spread: 0.02, level: 0.34, tail: 0.5, fall: 40, range: 320 } as const

/**
 * 밤의 전조등과 미등 빛점.
 * 가까이서는 등 크기의 밝은 알맹이와 옅은 번짐, 멀리서는 한 화소보다 작아지지 않는 점이다.
 */
export class LampPoints {
  readonly mesh: Mesh
  /** 노면에 비친 줄 */
  readonly streak: Mesh
  private attr: InstancedBufferAttribute
  private geo = new InstancedBufferGeometry()
  private streakGeo = new InstancedBufferGeometry()
  private n = 0
  private eye = new Vector3()
  /** 비친 줄을 그릴 만큼 가까운 차가 있는지. 하늘에서 볼 때는 줄을 통째로 그리지 않는다 */
  private close = false

  constructor(private cap = 24000) {
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    this.geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
    this.geo.setIndex([0, 1, 2, 0, 2, 3])
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.attr = new InstancedBufferAttribute(new Float32Array(cap * 4), 4)
    this.attr.setUsage(DynamicDrawUsage)
    this.geo.setAttribute('iNow', this.attr)
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending })
    m.name = 'vehicle-light'
    const at = attribute('iNow', 'vec4')
    // 방위의 정수부에 앞(0)·뒤(1)를 싣는다
    // 200의 자리는 물 위의 등(배)이라는 표시다. 바닥에 비친 줄을 그리지 않는다
    const back = at.w.div(100).floor().mod(2)
    const yaw = at.w.mod(100).sub(50)
    const fwd = vec3(cos(yaw), 0, sin(yaw).negate()).mul(back.mul(-2).add(1))
    const view = cameraPosition.sub(at.xyz).toVar()
    const dist = view.length().toVar()
    const dir = view.div(dist)
    const right = normalize(cross(vec3(0, 1, 0), dir))
    const up = cross(dir, right)
    const facing = smoothstep(0.02, 0.7, fwd.dot(dir))
    const far = smoothstep(PAIR_UNTIL * 0.6, 420, dist)
    const wide = mix(0.42, 0.3, back)
    const size = mix(mix(0.5, 0.34, back), max(wide, dist.mul(0.0011)), far)
    // 차체에 파묻히지 않게 카메라 쪽으로 조금 당긴다. 가까이서 많이 당기면 차 앞에 떠 보인다
    m.positionNode = movedPosition(at.xyz.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(size)).add(dir.mul(mix(0.12, 0.5, far))))
    const r = uv().sub(0.5).length().mul(2)
    const k = varying(far)
    const b = varying(back)
    // 멀리: 점이 화소보다 커진 만큼 어둡게 해 멀수록 옅어진다
    const spread = varying(wide.div(size).pow(0.9))
    const point = mix(
      vec3(1, 0.74, 0.44).mul(min(0.42, world.exposure.reciprocal().mul(FAR_FRONT))),
      vec3(1, 0.09, 0.03).mul(min(0.16, world.exposure.reciprocal().mul(FAR_BACK))),
      b,
    )
      .mul(smoothstep(1, 0, r).pow(2.2))
      .mul(spread)
    // 가까이: 렌즈만 한 알맹이(번짐이 시작되는 9를 조금 넘는다)와 둘레의 옅은 빛무리
    const core = smoothstep(0.26, 0.05, r).mul(mix(15, 1.9, b))
    const halo = smoothstep(1, 0, r)
      .pow(3)
      .mul(mix(1.1, 0.42, b))
    const near = mix(vec3(1, 0.93, 0.8), vec3(1, 0.045, 0.02), b)
      .mul(core.add(halo))
      .div(world.exposure)
    m.colorNode = mix(near, point, k)
      .mul(varying(facing.mul(0.94).add(0.06)))
      .mul(smoothstep(0.25, 0.9, world.night))
    this.mesh = new Mesh(this.geo, m)
    this.mesh.name = 'vehicle-light'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 20
    this.streak = this.createStreak()
  }

  /**
   * 노면에 길쭉하게 비친 전조등과 미등. 점과 같은 버퍼를 읽는다. 등이 낮아(0.7m) 비친 줄이 차 바로 앞에서 눈 쪽으로 뻗는다.
   * 화면 공간 반사가 없는 단계와 화면 밖의 차에도 남는다. 식은 night/lib/glint-streaks.ts와 같다
   */
  private createStreak() {
    const g = this.streakGeo
    const rows = 5
    const at: number[] = []
    const uvs: number[] = []
    const index: number[] = []
    for (let i = 0; i <= rows; i++)
      for (const x of [-1, 1]) {
        at.push(x, i / rows, 0)
        uvs.push((x + 1) / 2, i / rows)
        if (i < rows && x < 0) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2)
      }
    g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
    g.setIndex(index)
    g.setAttribute('iNow', this.attr)
    g.boundingSphere = new Sphere(new Vector3(), 1e9)
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide })
    m.name = 'vehicle-glint'
    const now = attribute('iNow', 'vec4')
    const back = now.w.div(100).floor().mod(2)
    const water = now.w.div(200).floor()
    const yaw = now.w.mod(100).sub(50)
    const fwd = vec3(cos(yaw), 0, sin(yaw).negate()).mul(back.mul(-2).add(1))
    const corner = positionGeometry
    const foot = now.y.sub(LAMP_HEIGHT)
    const h = cameraPosition.y.sub(foot).toVar()
    const off = cameraPosition.xz.sub(now.xz).toVar()
    const away = off.length().max(0.5).toVar()
    const dir = off.div(away).toVar()
    const ln = mix(Math.log(STREAK.stretch[0]), Math.log(STREAK.stretch[1]), corner.y)
    const t = away
      .mul(h.max(0.3))
      .div(h.max(0.3).add(exp(ln).mul(LAMP_HEIGHT)))
      .toVar()
    const half = t.mul(STREAK.spread).add(STREAK.half)
    const xz = cameraPosition.xz.sub(dir.mul(t)).add(vec2(dir.y.negate(), dir.x).mul(corner.x.mul(half)))
    // 비탈에서는 등 밑의 땅과 그 자리의 땅의 높이 차만큼 따라간다
    const ground = (p: N) => maps.terrain.sample(cityUv(vec3(p.x, 0, p.y))).level(0).r
    const p = vec3(xz.x, foot.add(ground(xz).sub(ground(now.xz))).add(0.05), xz.y)
    const view = cameraPosition.sub(p)
    m.positionNode = movedPosition(p.add(view.mul(0.05)))
    const facing = smoothstep(0.1, 0.8, fwd.xz.dot(dir))
    const cos0 = h.max(0.05).div(h.mul(h).add(t.mul(t)).sqrt())
    const color = varying(
      mix(vec3(1, 0.9, 0.74), vec3(1, 0.07, 0.025).mul(STREAK.tail), back)
        .mul(facing)
        .mul(away.div(STREAK.fall).pow2().add(1).reciprocal())
        .mul(cos0.oneMinus().pow(3.2))
        .mul(smoothstep(0.2, 0.8, h))
        .mul(smoothstep(2, 6, away))
        .mul(smoothstep(STREAK.range * 0.6, STREAK.range, away).oneMinus())
        .mul(water.oneMinus().max(0))
        .mul(smoothstep(0.25, 0.9, world.night))
        .mul(nightFx.glints)
        .mul(STREAK.level)
        .div(world.exposure),
    )
    const along = varying(ln)
    const v = uv()
    const x = v.x.mul(2).sub(1)
    const shape = exp(x.mul(x).mul(-3.2))
      .mul(exp(along.mul(along).mul(-0.5)))
      .mul(smoothstep(0, 0.15, v.y))
      .mul(smoothstep(0, 0.1, v.y.oneMinus()))
      // 해변에 서면 큰길의 줄이 모래 위까지 온다. 모래와 풀밭은 비추지 않는다
      .mul(paved(positionWorld))
    m.maskNode = shape.greaterThan(0.01)
    m.mrtNode = overRoad(...shineAtNight(...SHINE.asphalt))
    m.colorNode = color.mul(shape)
    const mesh = new Mesh(g, m)
    mesh.name = 'vehicle-glint'
    mesh.frustumCulled = false
    mesh.renderOrder = 19
    return mesh
  }

  begin(eye: Vector3) {
    this.n = 0
    this.eye.copy(eye)
    this.close = false
  }

  push(x: number, y: number, z: number, yaw: number, back: boolean, water = false) {
    if (this.n >= this.cap) return
    const a = this.attr.array as Float32Array
    const o = this.n++ * 4
    this.close ||= !water && Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) < STREAK.range
    a[o] = x
    a[o + 1] = y
    a[o + 2] = z
    a[o + 3] = yaw + 50 + (back ? 100 : 0) + (water ? 200 : 0)
  }

  end() {
    this.attr.clearUpdateRanges()
    this.attr.addUpdateRange(0, this.n * 4)
    this.attr.needsUpdate = this.n > 0
    this.geo.instanceCount = this.n
    this.mesh.visible = this.n > 0
    this.streakGeo.instanceCount = this.n
    this.streak.visible = this.close && world.night.value > 0.25 && nightFx.glints.value > 0
  }
}
