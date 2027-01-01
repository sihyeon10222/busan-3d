import { AddEquation, CircleGeometry, CustomBlending, MeshBasicNodeMaterial, OneFactor, PlaneGeometry, type Material } from 'three/webgpu'
import { MovingBatch } from './moving-batch'
import { movedPosition } from '../tsl/motion'
import {
  Fn,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  exp,
  float,
  max,
  min,
  mix,
  positionGeometry,
  screenSize,
  select,
  smoothstep,
  uniform,
  varying,
  vec3,
  vec4,
  type N,
} from '../tsl/tsl'
import { areaUv, insideArea, maps, world } from '../tsl/world'

/** 등이 눈에 닿는 빛을 세는 단위각(rad). 화면의 해상도가 달라도 같은 밝기의 별이 되게 화소 대신 쓴다 */
const REF = 1 / 1600
/**
 * 이보다 약하게 닿는 빛은 거리의 제곱보다 천천히 준다. 제곱 그대로면 3km 밖의 가로등이 화소 하나의 십분의 일로 옅어져 사라진다.
 * 사진과 눈은 어둠 속의 점광을 번진 별로 본다(연출). 1이면 제곱 그대로다
 */
const FAINT = { from: 30, keep: 0.55 }
/** 별의 심지: 가장 작을 때의 화소와 각(rad, 표준편차), 가장 밝을 때의 화면 밝기 */
const CORE = { pixels: 0.72, angle: 0.0004, most: 22 }
/** 둘레의 빛무리: 각(rad)과 밝기, 그리고 저마다의 끝 */
const HALO = { angle: 0.011, least: 0.0045, most: 0.042, power: 0.17, brightest: 0.75 }
/**
 * 물에 비친 등의 세기에 곱하는 값. 화면의 별은 하얗게 타는 밝기에서 잘린 값이고, 등이 정말로 내는 빛은 그 수백 배다(등 밑의 땅이 받는 빛으로 셈하면 240배).
 * 물결은 그 빛을 세로로 길게 펴므로, 잘리지 않은 세기로 펴야 실제처럼 빛기둥이 남는다
 */
const ON_WATER = 130

/** 더하기만 하는 재질의 섞기. 알파에는 이 빛의 화면 밝기를 더해 적는다: 공기 원근(engine)이 뒤의 배경까지의 공기로 등불을 지우지 않게 한다 */
export const addLight = (m: Material) => {
  m.transparent = true
  m.depthWrite = false
  m.blending = CustomBlending
  m.blendEquation = AddEquation
  m.blendSrc = m.blendDst = m.blendSrcAlpha = m.blendDstAlpha = OneFactor
}

/** 화소 하나의 각(rad). 물에 비친 그림처럼 해상도가 다른 그리기에서도 맞는다 */
const pixelAngle = (): N => float(2).div(cameraProjectionMatrix.element(1).y.abs().mul(screenSize.y))

/** 세기 power(화면 밝기 x ㎡)의 등이 거리 d에서 눈에 닿는 빛. 공기를 지나며 준 몫까지 */
const arriving = (power: N, d: N): N => {
  const raw = power.div(d.mul(REF).pow(2)).toVar()
  const seen = select(raw.lessThan(FAINT.from), raw.div(FAINT.from).max(1e-6).pow(FAINT.keep).mul(FAINT.from), raw)
  return seen.mul(exp(world.haze.mul(d).mul(-0.8)))
}

/**
 * 밤의 등불(가로등, 등대, 배의 등, 차의 앞뒤등). 5m에서 수 km까지 한 식으로 그린다: 가까이는 등의 형상 둘레의 빛무리, 멀리는 심지가 또렷한 별.
 * - 화면에는 늘 카메라를 보는 판 하나를 더한다(glare).
 * - 물에는 불투명한 작은 원이 비친다(water). 바다의 반사 그림에만 그려지고, 바다가 세로로 길게 늘여 빛기둥으로 만든다.
 */
export class LightPoints {
  readonly meshes
  private glare: MovingBatch
  private water: MovingBatch
  /** 켜진 정도(0~1). 한 번만 채우는 등이 시간대를 따라 켜지고 꺼지게 한다 */
  private dim = uniform(1)

  constructor(name: string) {
    this.glare = new MovingBatch(new PlaneGeometry(2, 2), glareMaterial(this.dim), { name: `${name}-glare` })
    this.glare.mesh.renderOrder = 9
    // 바다가 이름을 보고 고른다(features/sea의 Mirror). 화면에는 그리지 않는다
    this.water = new MovingBatch(new CircleGeometry(1, 6), waterMaterial(this.dim), { name: `water-lights-${name}` })
    this.water.mesh.layers.disableAll()
    this.meshes = [this.glare.mesh, this.water.mesh]
    for (const m of this.meshes) m.receiveShadow = false
  }

  begin() {
    this.glare.begin()
    this.water.begin()
  }

  /**
   * r = 등의 반지름(m), power = 세기(화면 밝기 x ㎡), ahead = 보는 쪽으로 내미는 거리(m. 등롱이나 등갓 속에 묻히지 않게),
   * down = 아래를 비추는 등이면 1(위에서 내려다보면 옅다)
   */
  push(x: number, y: number, z: number, r: number, color: readonly number[], power: number, before: readonly number[] = [x, y, z], ahead = 0.15, down = 0) {
    if (power < 0.002) return
    for (const b of [this.glare, this.water])
      b.push([x, y, z, r], [before[0], before[1], before[2], r], [ahead, down, 1, 0], [color[0], color[1], color[2], power])
  }

  end() {
    this.glare.end()
    this.water.end()
  }

  /** 모든 등을 이만큼만 켠다. 자리가 바뀌지 않는 등은 한 번만 채우고 이것으로 켜고 끈다 */
  set level(k: number) {
    this.dim.value = k
    for (const m of [this.glare, this.water]) m.mesh.visible = k > 0.01 && m.count > 0
  }
}

const parts = () => {
  const now = attribute('iNow', 'vec4')
  const old = attribute('iOld', 'vec4')
  const pose = attribute('iPose', 'vec4')
  const tint = attribute('iTint', 'vec4')
  const toEye = cameraPosition.sub(now.xyz).toVar()
  const d = toEye.length().max(0.4).toVar()
  const view = cameraViewMatrix as N
  const right = vec3(view.element(0).x, view.element(1).x, view.element(2).x)
  const up = vec3(view.element(0).y, view.element(1).y, view.element(2).y)
  // 갓을 쓴 등은 위에서 보면 등은 보이지 않고 갓과 기둥에 번진 빛만 보인다
  const shade = mix(float(1), smoothstep(0.02, 0.75, toEye.y.div(d)).oneMinus().mul(0.75).add(0.25), pose.y)
  return { now, old, pose, tint, toEye, d, shade, plane: right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)) }
}

const glareMaterial = (dim: N) => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'light-glare'
  addLight(m)
  const { now, old, pose, tint, toEye, d, shade, plane } = parts()
  const flux = arriving(tint.a.mul(shade).mul(dim), d).toVar()
  const pixel = pixelAngle().toVar()
  const core = max(pixel.mul(CORE.pixels), CORE.angle).toVar()
  // 등이 화소 몇 개로 보일 만큼 가까우면 등의 형상이 심지를 맡는다
  const solid = smoothstep(1.2, 3.5, now.w.div(d).div(pixel)).oneMinus()
  const peak = min(flux.mul((REF * REF) / (2 * Math.PI)).div(core.mul(core)), CORE.most).mul(solid)
  const spread = flux.div(FAINT.from).toVar()
  const wide = spread.pow(0.25).mul(HALO.angle).clamp(HALO.least, HALO.most).toVar()
  const glow = min(spread.pow(0.45).mul(HALO.power), HALO.brightest)
  /** 판의 반 너비가 보이는 각. 심지가 잘리지 않게 넉넉히 */
  const half = max(wide, core.mul(3.3)).toVar()
  const spot = plane
    .mul(half)
    .mul(d)
    .add(toEye.div(d).mul(pose.x.add(half.mul(d).mul(0.5)).min(d.mul(0.5))))
  m.positionNode = movedPosition(spot.add(now.xyz), spot.add(old.xyz))
  const at = varying(positionGeometry.xy)
  const shape = varying(vec4(half.div(core), half.div(wide), peak, glow))
  const hue = varying(tint.rgb)
  m.colorNode = Fn(() => {
    const q = at.length().toVar()
    const c = exp(q.mul(shape.x).pow(2).mul(-0.5)).mul(shape.z).toVar()
    const h = q.mul(shape.y).min(1).oneMinus().toVar()
    // 심지는 필름을 태워 희게, 빛무리는 등의 색 그대로
    const lit = mix(hue, vec3(1), c.div(CORE.most).min(1).mul(0.6))
      .mul(c)
      .add(hue.mul(h.mul(h).mul(h).mul(shape.w)))
    return vec4(lit.div(world.exposure), lit.dot(vec3(0.2126, 0.7152, 0.0722)))
  })()
  return m
}

const waterMaterial = (dim: N) => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'light-mirrored'
  const { now, old, tint, toEye, d, shade, plane } = parts()
  const half = max(now.w.div(d), pixelAngle().mul(1.15)).toVar()
  // 뒤집힌 카메라의 그림에는 땅이 없다. 언덕 너머의 등이 물에 비치지 않게 등에서 눈까지 지형을 여덟 걸음 짚는다
  const open = Fn(() => {
    const over = float(0).toVar()
    // 물에 비친 길은 수면에서 꺾인다. 뒤집힌 카메라에서는 수면 위로 나온 데까지만 본다
    const end = now.y.div(now.y.add(cameraPosition.y.negate().max(0.1))).min(1)
    for (let i = 1; i <= 8; i++) {
      const p = now.xyz.add(toEye.mul(end.mul((i / 8.5) ** 1.6)))
      const uv = areaUv(p)
      over.assign(max(over, maps.terrain.sample(uv).level(0).r.sub(p.y).mul(insideArea(uv))))
    }
    return smoothstep(0.5, 2.5, over).oneMinus()
  })()
  const flux = tint.a
    .mul(shade)
    .mul(dim)
    .div(d.mul(d))
    // 수평선까지 빛기둥이 남도록 먼 등은 거리의 제곱보다 천천히 준다(FAINT와 같은 까닭)
    .mul(d.div(350).max(1).pow(0.55))
    .mul(exp(world.haze.mul(d).mul(-0.8)))
  const spot = plane.mul(half).mul(d)
  m.positionNode = movedPosition(spot.add(now.xyz), spot.add(old.xyz))
  m.colorNode = varying(
    tint.rgb
      .mul(flux)
      .mul(open)
      .mul(ON_WATER / Math.PI)
      .div(half.mul(half)),
  ).div(world.exposure)
  return m
}
