import {
  AdditiveBlending,
  BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import {
  Fn,
  attribute,
  cameraViewMatrix,
  exp,
  float,
  fract,
  int,
  max,
  mix,
  modelWorldMatrix,
  positionPrevious,
  select,
  sin,
  smoothstep,
  uniform,
  uniformArray,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from '../../../shared/tsl/tsl'
import { lampTint, lampsOn, nightFx, world } from '../../../shared/tsl/world'

/**
 * scripts/web/bake_lamps.py의 KIND와 같은 번호. 모두 연출값이다.
 * nit = 휘도, radius = 멀리서 본 빛점의 반지름이자 가까이에서 본 빛무리의 반지름(m), core = 가까이에서 본 심지의 반지름(m),
 * near = 이 거리(m)까지 다가가면 사라지기 시작해 반에서 다 사라진다. 그 안에서는 등갓의 빛나는 면이 보인다.
 */
const LOOK: { nit: number; radius: number; core: number; near: number }[] = [
  { nit: 900, radius: 0.9, core: 0.3, near: 40 },
  { nit: 420, radius: 0.55, core: 0.24, near: 30 },
  { nit: 420, radius: 0.55, core: 0.24, near: 30 },
  { nit: 2400, radius: 2.1, core: 0.5, near: 45 },
  { nit: 800, radius: 1.2, core: 0.45, near: 20 },
]
/** 빛점이 심지에서 radius까지 커지는 거리(m). 이 밖의 하늘 화각에서는 점이 이어져 밤의 시가지로 읽혀야 한다 */
const GROW = [160, 520]
/** 심지 둘레의 빛무리. 노출한 뒤에도 하얗게 차지 않아야 공이 아니라 번진 빛으로 보인다 */
const HALO = 0.07
const STREET = 2.5
/** 빛점의 가장 작은 반지름(화소). 이보다 작으면 화소 사이로 빠져 점이 사라진다 */
const MIN_PIXELS = 1.7
const FLOOD = 3
/** 원본의 발광 단위(nit) -> 선형 장면 단위 */
const NIT = 0.045 / 683
/** 밤의 하늘 화각이 쓰는 노출(look의 time-looks.ts). 노출이 이보다 열리면 그만큼 눌러 등이 하얗게 번지지 않게 한다 */
const AIR_EXPOSURE = 2 ** 8.9
/**
 * 먼 등 가운데 밝은 심지로 남기는 몫과 그 등의 옅어지는 지수, 배율.
 * 모든 등을 넓힌 만큼 옅게 하면 1km 밖에서 하얗게 차는 점이 하나도 남지 않는다(refl.md 3.5). 사진의 먼 시가지는 드문드문 밝은 점이 박혀 있다.
 * 모두를 밝히면 하늘에서 본 시가지 전체가 떠서 일부만 남긴다
 */
const FAR_CORE = { share: 0.16, power: 0.55, gain: 1.5 }
/** 먼 등의 색을 짙게 하는 몫(0 = 그대로, 1 = 색의 제곱) */
const FAR_TINT = 0.8
/** 심지로 남기지 않는 먼 가로등의 밝기 배율 */
const FAR_LEVEL = 0.4

interface Block {
  x: number
  z: number
  first: number
  count: number
  top: number
}

/**
 * 도시의 등불 7만여 개. 가로등은 몇백 m만 떨어져도 화소보다 작아 사라지므로 빛점을 따로 그린다.
 * 늘 두 화소 넘게 그리되 넓힌 만큼 옅게 한다. 큰길뿐 아니라 골목까지 점으로 이어져야 하늘에서 본 밤의 시가지가 읽힌다.
 * 거리에서는 등갓만 한 심지와 옅은 빛무리로 줄고, 코앞에서는 부품과 구역이 그린 등에 맡기고 사라진다.
 */
export class LampField {
  readonly group = new Group()
  readonly clock = uniform(0)
  private eye = uniform(new Vector3())
  private pixel = uniform(0.001)
  private size = new Vector2()

  constructor(data: Container) {
    // 바다의 반사 그림은 이름이 night로 시작하는 것을 그리지 않는다(sea/lib/mirror.ts)
    this.group.name = 'night-lamps'
    const { block, low, span, blocks } = data.head as unknown as { block: number; low: number; span: number; blocks: Block[] }
    const at = data.data.l_at as Uint16Array
    const material = this.createMaterial(new Vector3(block, span, block), low)
    const quad = new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)
    const corner = new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)
    for (const b of blocks) {
      const g = new InstancedBufferGeometry()
      g.setAttribute('position', quad)
      g.setAttribute('uv', corner)
      g.setIndex([0, 1, 2, 0, 2, 3])
      g.setAttribute('iAt', new InstancedBufferAttribute(at.slice(b.first * 4, (b.first + b.count) * 4), 4, true))
      g.instanceCount = b.count
      const half = b.top / 2
      g.boundingSphere = new Sphere(new Vector3(block / 2, half, block / 2), Math.hypot(block * 0.7072, half) + 30)
      const m = new Mesh(g, material)
      m.name = 'night-lamps'
      m.position.set(b.x, 0, b.z)
      m.matrixAutoUpdate = false
      m.updateMatrix()
      m.renderOrder = 30
      this.group.add(m)
    }
  }

  private createMaterial(scale: Vector3, low: number) {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending })
    m.name = 'night-lamps'
    const iAt = attribute('iAt', 'vec4')
    const kind = iAt.w.mul(65535).round()
    const look = uniformArray(LOOK.map((l) => new Vector4(l.nit * NIT, l.radius, l.near, l.core))).element(int(kind))
    const local = iAt.xyz.mul(vec3(scale.x, scale.y, scale.z)).add(vec3(0, low, 0))
    const at = modelWorldMatrix.mul(vec4(local, 1)).xyz
    const dist = at.sub(this.eye).length()
    const least = dist.mul(this.pixel).mul(MIN_PIXELS)
    const radius = max(look.y, least)
    const grown = smoothstep(GROW[0], GROW[1], dist)
    /** 빛나는 심지가 사각형에서 차지하는 몫. 멀면 1이라 빛점이 사각형을 다 채운다 */
    const core = varying(max(mix(look.w, look.y, grown), least).div(radius))
    const right = vec3(cameraViewMatrix[0].x, cameraViewMatrix[1].x, cameraViewMatrix[2].x)
    const up = vec3(cameraViewMatrix[0].y, cameraViewMatrix[1].y, cameraViewMatrix[2].y)
    const corner = attribute('position', 'vec3')
    m.positionNode = Fn(() => {
      // 등갓 형상에 반쯤 묻히지 않게 눈 쪽으로 조금 당긴다
      const toward = at.sub(this.eye).div(dist.max(0.01))
      const p = local
        .sub(toward.mul(0.6))
        .add(right.mul(corner.x.mul(radius)))
        .add(up.mul(corner.y.mul(radius)))
        .toVar()
      positionPrevious.assign(p)
      return p
    })()
    // 자리마다 다른 값. 등마다 밝기가 조금씩 다르고 드물게 꺼져 있다
    const rnd = fract(sin(at.x.mul(12.9898).add(at.z.mul(78.233))).mul(4375.5453))
    const isStreet = kind.lessThan(STREET)
    const isFlood = kind.equal(FLOOD)
    // 자리로 정한 둘째 난수. 밝기의 난수(rnd)와 겹치면 밝은 등만 심지로 남는다
    const rare = fract(sin(at.x.mul(39.346).add(at.z.mul(11.135))).mul(2578.146))
    const bright = select(rare.lessThan(FAR_CORE.share), float(1), float(0))
      .mul(nightFx.farCore)
      .mul(select(isStreet, float(1), float(0)))
    // 멀리서 화소만 한 점이 되면 노출을 곱한 값이 세 채널 모두 1을 넘어 흰 점으로 찬다. 색을 짙게 해 주황과 금빛이 남게 한다
    const street = lampTint(at.xz).toVar()
    const tone = select(
      isStreet,
      mix(street, street.mul(street), grown.mul(FAR_TINT).mul(bright.oneMinus())),
      select(isFlood, mix(vec3(1, 0.93, 0.8), vec3(1, 0.8, 0.55), smoothstep(0.55, 0.6, rnd)), vec3(1, 0.05, 0.02)),
    )
    const vary = select(
      isStreet.or(isFlood),
      rnd
        .mul(0.5)
        .add(0.65)
        .mul(smoothstep(0.02, 0.03, rnd)),
      float(1),
    )
    // 항공 장애등은 건물마다 박자가 조금씩 어긋나 천천히 깜박인다
    const blink = smoothstep(-0.3, 0.6, sin(this.clock.mul(2.2).add(rnd.mul(2.4))))
      .mul(0.9)
      .add(0.1)
    const pulse = select(isStreet.or(isFlood), float(1), blink)
    const power = mix(float(1.25), float(FAR_CORE.power), bright)
    // 심지로 남기지 않는 먼 등은 낮춰 색이 남게 한다. 낮추지 않으면 화면 값이 8~28이라 빛무리까지 흰빛이다
    const dim = mix(float(1), look.y.div(radius).pow(power), 0.96).mul(
      mix(float(1), mix(float(FAR_LEVEL), float(FAR_CORE.gain), bright), grown.mul(select(isStreet, float(1), float(0)))),
    )
    const shown = smoothstep(look.z.mul(0.5), look.z, dist)
    const adapt = float(AIR_EXPOSURE).div(world.exposure).clamp(0.12, 1)
    const color = varying(tone.mul(look.x).mul(vary).mul(pulse).mul(dim).mul(shown).mul(adapt).mul(lampsOn))
    const r = uv().sub(vec2(0.5)).length().mul(2)
    const k = r.div(core)
    const halo = varying(mix(float(HALO), float(0.15), grown))
    m.colorNode = vec4(color.mul(exp(k.mul(k).mul(-5)).mul(0.85).add(r.oneMinus().max(0).pow(3).mul(halo))), 1)
    return m
  }

  update(dt: number, renderer: WebGPURenderer, camera: PerspectiveCamera) {
    this.group.visible = world.night.value > 0.01
    this.clock.value += dt
    ;(this.eye.value as Vector3).copy(camera.position)
    const h = renderer.getDrawingBufferSize(this.size).y
    this.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, h)
  }
}
