import { normalMap } from 'three/tsl'
import {
  CustomBlending,
  DataArrayTexture,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
} from 'three/webgpu'
import type { Pixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import type { CampusContext } from '../../../shared/lib/feature'
import { instanceTransform } from '../../../shared/scene/instance-field'
import { movingTransform } from '../../../shared/scene/moving-batch'
import {
  Fn,
  If,
  attribute,
  cameraPosition,
  cos,
  dot,
  float,
  floor,
  fract,
  int,
  mix,
  normalLocal,
  normalWorld,
  normalize,
  positionGeometry,
  positionWorld,
  reflect,
  select,
  sin,
  smoothstep,
  step,
  texture,
  uint,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { dissolve } from '../../../shared/tsl/dissolve'
import { lampPool, nightFill } from '../../../shared/tsl/lamps'
import { paneWarp, sunGlint, surroundings } from '../../../shared/tsl/surroundings'
import { bakedSun, besideWall, lampOf, maps as area, skyBands, world } from '../../../shared/tsl/world'
import { weatherWall } from './facade'

/** campus/materials.json의 한 줄 */
export interface MaterialInfo {
  name: string
  color: number[]
  rough: number
  metal: number
  scale?: number
  tex?: string
  /** 그림 층의 번호. 그림이 없으면 -1 */
  layer: number
  /** 켜진 화면처럼 스스로 내는 빛(노출을 곱한 뒤의 밝기). 방 안의 재질만 쓴다 */
  glow?: number
  /** 인스턴스의 색을 받지 않는다(의자의 쇠다리, 인쇄물). 방 안의 재질만 쓴다 */
  fixed?: boolean
}

/**
 * 층을 가로 cols장씩 줄지어 놓은 그림(scripts/bake_materials.py)을 배열 그림으로 올린다.
 * WebP의 한 변이 16,383화소까지라 세로로만 쌓을 수 없어 격자로 담겨 온다.
 */
export const layered = (p: Pixels, layers: number, cols: number, srgb: boolean) => {
  const size = p.width / cols
  const data = new Uint8Array(size * size * 4 * layers)
  const row = size * 4
  for (let l = 0; l < layers; l++) {
    const x = (l % cols) * row
    const y = Math.floor(l / cols) * size
    for (let j = 0; j < size; j++) {
      const from = (y + j) * p.width * 4 + x
      data.set(p.pixels.subarray(from, from + row), (l * size + j) * row)
    }
  }
  const t = new DataArrayTexture(data, size, size, layers)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return dropPixels(t)
}

export interface SurfaceMaps {
  /** 색(평균으로 나눈 것의 절반)과 법선·거칠기·틈의 가림 */
  color: DataArrayTexture
  detail: DataArrayTexture
}

const flat = (n: N): N => varying(n).setInterpolation('flat')

/**
 * 형광등 하나가 1m 거리에 주는 복사조도. 강의실의 책상에서 등과 흐린 날의 창빛이 엇비슷해지는 값이다(실제로 등 400럭스, 창빛은 창가 1,500럭스에서 안쪽 150럭스).
 * 이보다 약하면 낮의 방이 통째로 하늘빛에 물들고, 창가와 안쪽의 차이가 읽히지 않는다
 */
export const LAMP = 0.2
/** 켜진 LED 판의 휘도(선형 장면 단위) */
const LED = 0.42

export interface RoomLight {
  /** 실내등이 켜져 있으면 1 */
  lamps: N
  /** 재질이 곱하는 실내등의 밝기. 밤에는 줄인다 */
  level: N
  /** 밤에 바깥에서 들여다보고 있으면 1. 켜진 창이 거리에서 가장 밝아야 밤으로 보인다 */
  peek: N
}

/**
 * 밤에 실내등을 이만큼으로 줄인다. 밤의 노출은 바깥의 하늘에 맞춰 크게 열려 있어, 낮과 같은 세기면 길에서 본 창이 모두 하얗게 탄다.
 * 방 안에서는 노출이 그만큼 더 열리므로 밝기가 같아 보인다.
 */
export const ROOM_AT_NIGHT = 0.073
/** 해질녘(world.night 0.75)에도 밤에 가깝게 줄인다. 하늘이 이미 어두워 창이 먼저 밝아 보인다 */
const NIGHT_SHAPE = 0.38

/** 바깥에서 본 켜진 방은 이만큼 더 밝다. 방 안의 노출은 등에 맞춰져 있지만 거리의 노출은 밤하늘에 맞춰져 있어, 그대로 두면 창이 회색이다 */
const PEEK = 4.2
/** 밤에 불이 켜져 있는 방의 몫. 다 켜져 있으면 건물이 흰 띠를 두른 것처럼 보인다 */
const LATE = 0.42

export const createRoomLight = (): RoomLight => {
  const lamps = uniform(1)
  const peek = uniform(0) as N
  const night = mix(float(1), float(ROOM_AT_NIGHT), (world.night as N).max(1e-4).pow(NIGHT_SHAPE))
  return { lamps, peek, level: (lamps as N).mul(night).mul(peek.mul(PEEK - 1).add(1)) }
}

/** 방 번호를 창의 판에 실린 씨앗(scripts/kit/panes.py의 inside)으로 바꾼다. 방을 받기 전과 뒤에 같은 방이 켜져 있어야 한다 */
const seedOfRoom = (id: N): N => fract(float(id).mul(0.618034)).mul(255).round()

/** 바깥에서 들여다본 방이 켜져 있는지(0~1). key = 방이나 창마다 다른 값. 안에 들어가 있을 때는 모두 그대로 둔다 */
export const litLate = (key: N, peek: N): N => mix(float(1), step(fract(float(key).mul(0.7548777).add(0.37)), float(LATE)), peek)

/** 구운 빛(scripts/pack_lightmap.py). 없으면 굽기 전의 어림값으로 그린다 */
export interface BakedLight {
  map: Texture
  /** 몫(하늘빛, 되비친 햇빛, 실내등)마다의 눈금 */
  scale: number[]
  /** 방 번호마다 빛 지도 면의 평균. 벽의 표지가 쓴다 */
  rooms: Record<string, number[]>
  /** 방 번호마다 빛 격자의 자리. 가구처럼 빛 지도가 없는 것이 쓴다. 없으면 방의 평균을 쓴다 */
  probes?: Record<string, Probe>
}

/**
 * 방 하나의 빛 격자(scripts/kit/radiosity.py의 probe_grid): 책상 높이의 점마다 여섯 쪽에서 드는 빛. 빛 지도 안의 네모 여섯 칸(가로 3, 세로 2)이다.
 * at = 네모의 왼쪽 위 화소, n = 한 칸의 화소 수, o = 첫 점의 자리(건물 원점 기준 x, z), u = 가로축의 방향(x, z), step = 점의 간격(가로, 세로)
 */
export interface Probe {
  at: [number, number]
  n: [number, number]
  o: [number, number]
  u: [number, number]
  step: [number, number]
}

/** 무늬를 놓인 자리마다 미는 방식: 밀지 않음, 아무 데로나(나뭇결, 천), 책등의 칸만큼(가로 32칸, 세로 네 줄. scripts/kit/prints.py) */
const SHIFT = { none: 0, any: 1, spine: 2 }
/** 방 안의 재질이 더 갖는 성질을 실수 하나에 담는다: 스스로 내는 빛(0~1) + 미는 방식 x 2 + 인스턴스 색을 받지 않으면 8 */
const traitOf = (t: MaterialInfo) =>
  (t.glow ?? 0) + 2 * (t.tex === 'print:books' ? SHIFT.spine : t.tex?.startsWith('print') || !t.tex ? SHIFT.none : SHIFT.any) + (t.fixed ? 8 : 0)

/** 재질 번호로 색·거칠기·금속성을 표에서, 무늬를 배열 그림에서 읽어 재질에 넣는다. 돌려주는 것은 반사율 */
const applySurface = (m: MeshPhysicalNodeMaterial, table: MaterialInfo[], maps: SurfaceMaps, instanced = false) => {
  const mat = flat(attribute('mat', 'uvec4'))
  const col = varying(attribute('col', 'vec4'))
  const base = uniformArray(table.map((t) => new Vector4(t.color[0], t.color[1], t.color[2], t.rough)))
  const more = uniformArray(table.map((t) => new Vector4(t.metal, t.scale ?? 1, t.layer, traitOf(t))))
  const b = base.element(mat.x)
  const e = more.element(mat.x)
  /** 그림이 있는 재질이면 1 */
  const textured = e.z.greaterThanEqual(0).toFloat().toVar('textured')
  const layer = e.z.max(0)
  const shift = e.w.div(2).floor().mod(4)
  let at: N = attribute('uv', 'vec2').div(e.y)
  if (instanced) {
    // 같은 원형이 줄지어 서도 나뭇결과 책이 되풀이되지 않게 놓인 자리마다 무늬를 민다
    const seed = attribute('iPos', 'vec4').xz
    const r = flat(vec2(fract(sin(seed.dot(vec2(12.9898, 78.233))).mul(43758.5453)), fract(sin(seed.dot(vec2(39.346, 11.135))).mul(24634.6345))))
    at = at.add(select(shift.lessThan(0.5), vec2(0), select(shift.lessThan(1.5), r, floor(r.mul(vec2(32, 4))).div(vec2(32, 4)))))
  }
  const c = texture(maps.color, at).depth(layer)
  const d = texture(maps.detail, at).depth(layer)
  // 그림은 제 평균으로 나누어 절반으로 담겨 있다. 색과 거칠기의 크기는 표가 정하고 그림은 무늬만 준다
  const albedo = col.rgb
    .mul(col.rgb)
    .mul(b.rgb)
    .mul(mix(vec3(1), c.rgb.mul(2), textured))
    .toVar('albedo')
  m.colorNode = albedo
  const plain = b.a.mul(mix(float(1), d.b.mul(2), textured)).clamp(0.04, 1)
  // 넷째 값의 소수부에 번들거리는 정도가 담겨 있다
  const rough = plain.toVar('surfaceRough')
  m.roughnessNode = rough
  m.metalnessNode = e.x
  const bend = mix(vec2(0.5), d.rg, textured)
  const up = bend.mul(2).sub(1)
  m.normalNode = normalMap(vec3(bend, up.dot(up).oneMinus().max(0).sqrt().mul(0.5).add(0.5)))
  m.aoNode = mix(float(1), d.a, textured)
  return { albedo, mat, metal: e.x as N, rough: m.roughnessNode as N, glow: e.w.mod(2) as N, fixed: e.w.greaterThan(7.5) as N }
}

/** 버스의 앞등 밝기(밤. 노출을 곱한 뒤의 값으로 9부터 번진다) */
const BUS_LAMP = 6

/**
 * 바깥 면이 받는 하늘빛. 건물 사이와 나무 밑은 범위 그림(scripts/bake_shade.py)의 하늘 보임으로 가리고, 아래를 보는 면(필로티 천장, 처마)은 더 어둡게 한다.
 * 그 그림들은 해의 그늘(bakedSun)이 이미 읽는 것이라 표본기가 늘지 않는다.
 */
const openSky = (ctx: CampusContext) => ctx.skyLight(skyBands(besideWall).mul(normalWorld.y.smoothstep(-0.6, 0.2).mul(0.65).add(0.35)), false, true)

/** 건물 바깥의 불투명한 면과 길가의 소품. 땅은 ground-material.ts가 그린다 */
export const createSurfaceMaterial = (
  table: MaterialInfo[],
  maps: SurfaceMaps,
  ctx: CampusContext,
  /** 가로등처럼 자리만 여러 번 찍는 것(shared/scene/instance-field) */
  instanced = false,
  /** 찍는 자리마다 색이 다른 것(건물의 설비)이면 인스턴스 색을 곱한다 */
  tinted = false,
) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = instanced ? 'campus-props' : 'campus-surface'
  const { albedo: base, mat } = applySurface(m, table, maps)
  let albedo = base
  /** 면마다 실어 둔 값(색의 알파): 창이면 불이 켜질지 정하는 임의 값 */
  const key = varying(attribute('col', 'vec4')).a
  if (instanced) {
    const t = instanceTransform()
    m.positionNode = t.position
    m.normalNode = t.normal
    if (tinted) albedo = base.mul(t.color.mul(2)).toVar('tinted')
  }
  const kind = int(mat.x)
  let soiled = albedo
  if (!instanced) {
    const aged = weatherWall(albedo, mat, varying(attribute('uv', 'vec2')), table, ctx.quality.smallTextures)
    soiled = aged.color.toVar('aged')
    m.roughnessNode = (m.roughnessNode as N).add(aged.rough).clamp(0.04, 1)
  }
  m.colorNode = soiled
  m.envNode = openSky(ctx) as never
  // 밤의 창: 배의 구명정과 소품에 남은 어두운 판. 건물의 창은 따로 그린다(room-box.ts)
  const isWindow = kind
    .equal(int(table.findIndex((t) => t.name === 'void')))
    .or(kind.equal(int(table.findIndex((t) => t.name === 'window_far'))))
    .toFloat()
  m.emissiveNode = nightWindow(key)
    .mul(isWindow)
    .add(soiled.mul(lampPool().add(nightFill(float(0.5)))))
    // 멀리서 본 창의 번쩍임
    .add(sunGlint(positionWorld, normalWorld, normalize(positionWorld.sub(cameraPosition)), key).mul(isWindow))
  return m
}

/** 차의 정점 종류(scripts/build_props.py의 vehicles) */
/** 번호판 한 벌의 폭. 가림 그림 한 장에 여러 벌이 나란히 적혀 있다(부산 3D의 traffic_models.py) */
const PLATE_WIDTH = 208 / 1024
const CAR = { body: 1, glass: 2, head: 3, tail: 4, wheel: 5, plate: 8, far: 9 }

/** 바퀴의 정점을 굴러간 거리(iPose.w, m)만큼 돌린다. 바퀴의 uv에는 그림 자리 대신 중심(앞뒤 자리, 높이 = 반지름)이 적혀 있다 */
const wheelRoll = (v: N, before: 0 | 1, isNormal: boolean): N => {
  const gone = attribute('iNow', 'vec4').xyz.sub(attribute('iOld', 'vec4').xyz).length().mul(before)
  const at = attribute('uv', 'vec2')
  const r = at.y.mul(2).max(0.1)
  const c = isNormal ? vec3(0) : vec3(at.x.mul(16).sub(8), r, 0)
  const a = attribute('iPose', 'vec4').w.sub(gone).div(r)
  const q = v.sub(c)
  const turned = vec3(q.x.mul(cos(a)).add(q.y.mul(sin(a))), q.y.mul(cos(a)).sub(q.x.mul(sin(a))), q.z).add(c)
  return select(attribute('mat', 'uvec4').z.equal(uint(CAR.wheel)), turned, v)
}

/**
 * 차. 차체는 매끈한 면 하나이고 창, 문틈, 등, 띠는 가림 그림(masks)으로 가른다. 단계마다 같은 그림을 읽어 멀어져도 창의 자리가 그대로다.
 * paint를 주면 그 색의 차 한 대(버스), 안 주면 자리만 여러 번 찍는 주차된 차(인스턴스 색이 차체색).
 * moving이면 매 프레임 채우는 달리는 차(shared/scene/moving-batch). 바퀴가 구르고 밤에는 등을 켠다.
 * 부산 3D의 차 재질(web/src/features/traffic/lib/vehicle-material.ts)을 줄여 옮긴 것이다.
 */
export const createCarMaterial = (ctx: CampusContext, masks: DataArrayTexture, paint: N = null, moving = false) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = paint ? 'campus-bus' : moving ? 'campus-traffic' : 'campus-cars'
  let tint = paint
  let normal: N = null
  let brake: N = float(0)
  let pick: N = float(0)
  if (moving) {
    const t = movingTransform((before) => wheelRoll(positionGeometry, before, false), wheelRoll(normalLocal, 0, true))
    m.positionNode = t.position
    m.normalNode = normal = t.normal
    tint = t.tint.rgb
    pick = fract(t.tint.x.mul(9173).add(t.tint.y.mul(3571)))
    // 넷째 값 = 나와 있는 정도(0~1) + 멈춤등이면 2
    brake = step(1.5, t.tint.a)
    ;(m as unknown as { maskNode: N }).maskNode = dissolve(t.tint.a.sub(brake.mul(2)))
  } else if (!paint) {
    const t = instanceTransform()
    m.positionNode = t.position
    m.normalNode = normal = t.normal
    tint = t.color.mul(2)
    pick = t.random
  }
  const mat = flat(attribute('mat', 'uvec4'))
  const is = (k: number): N => mat.z.equal(uint(k)).toFloat()
  const own = varying(attribute('col', 'vec4'))
  const base = own.rgb.mul(own.rgb)
  const body = is(CAR.body).toVar('carBody')
  const far = is(CAR.far).mul(own.a)
  const cut = (x: N): N => smoothstep(0.34, 0.66, x)
  const plates = (masks.userData as { plates?: number }).plates ?? 1
  const turn = flat(pick.mul(plates).floor()).mul(PLATE_WIDTH).mul(is(CAR.plate))
  const q = texture(masks, attribute('uv', 'vec2').add(vec2(turn, 0)))
    .depth(mat.y)
    .toVar('carMask')
  const glass = cut(q.r).mul(body).max(is(CAR.glass)).toVar('carGlass')
  const black = smoothstep(0.1, 0.75, q.g).mul(body.max(is(CAR.plate)))
  const front = q.b.mul(2).sub(1)
  const rear = q.a.mul(2).sub(1)
  const head = cut(front).mul(body).max(is(CAR.head)).toVar('carHead')
  const chrome = cut(front.negate()).mul(body)
  const tail = cut(rear).mul(body).max(is(CAR.tail)).toVar('carTail')
  const band = cut(rear.negate()).mul(body)
  const painted0 = body.max(far)
  // 아래쪽은 길먼지로 조금 흐리다
  const dust = smoothstep(0.85, 0.2, varying(positionGeometry.y)).mul(0.12).add(0.02)
  const coat = mix(tint, vec3(0.165, 0.15, 0.128), dust)
  let c: N = mix(base, far.mul(coat).mul(base).add(body.mul(coat)), painted0)
  c = mix(c, base, band)
  c = mix(c, vec3(0.42, 0.43, 0.44), chrome)
  c = mix(c, vec3(0.012, 0.012, 0.013), black)
  c = mix(c, vec3(0.014, 0.017, 0.019), glass)
  c = mix(c, vec3(0.46, 0.47, 0.48), head)
  c = mix(c, vec3(0.2, 0.008, 0.006), tail)
  const color = vec3(c).toVar('carColor')
  m.colorNode = color
  const lamp = head.max(tail)
  const painted = painted0.mul(black.oneMinus()).mul(glass.oneMinus()).mul(lamp.oneMinus()).toVar('carPainted')
  const rough = float(mat.x).div(255)
  const metal = float(mat.w).div(255)
  m.roughnessNode = mix(mix(rough, float(0.34).add(dust.mul(0.6)), painted0), mix(float(0.05), float(0.16), head), glass.max(lamp))
  m.metalnessNode = mix(mix(metal, float(0.2), painted), float(0.75), chrome.max(head)).mul(glass.max(tail).oneMinus())
  // 도장 위의 맑은 막. 유리와 등은 그 자체가 매끈해서 두 겹으로 셈하지 않는다
  m.clearcoatNode = painted.mul(0.9)
  m.clearcoatRoughnessNode = float(0.04).add(dust.mul(0.6))
  // 따로 주지 않으면 막은 옮기기 전의 법선을 써서, 돌아선 차의 옆면이 통째로 회색 거울이 된다
  if (normal) m.clearcoatNormalNode = normal
  m.envNode = openSky(ctx) as never
  // 밤: 가로등의 빛 웅덩이를 받고, 달리는 차(버스)는 등을 켠다. 주차된 차의 등은 꺼져 있다
  const night = world.night
  const shine =
    paint || moving
      ? vec3(1, 0.93, 0.82)
          .mul(head)
          .mul(mix(float(0.3), float(BUS_LAMP), night))
          .add(
            vec3(1, 0.02, 0.01)
              .mul(tail)
              .mul(mix(float(0.08), float(1.1), night).add(brake.mul(1.5))),
          )
      : vec3(0)
  m.emissiveNode = color
    .mul(lampPool())
    // 가로등 빛은 조금 덜 받게 한다. 흰 차체는 땅보다 열 배 밝아 등 밑에서 하얗게 탄다
    .mul(0.6)
    // 등의 밝기는 노출을 곱한 뒤의 값으로 정했다. 나누지 않으면 밤의 노출(열 배 남짓)만큼 더 밝아 하얗게 탄다
    .add(shine.div(world.exposure))
  return m
}

/** 가로등의 빛나는 판(자리만 여러 번 찍는다). 낮에는 꺼진 흰 판이다 */
export const createLampGlowMaterial = () => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-lamp-glow'
  const t = instanceTransform()
  m.positionNode = t.position
  const col = varying(attribute('col', 'vec4'))
  m.colorNode = col.rgb
    .mul(col.rgb)
    .mul(vec3(1, 0.9, 0.74))
    .mul(mix(mix(float(0.01), float(0.55), world.daylight), float(GLOW), world.night))
  return m
}

/** 밤에 켜진 창의 휘도(가운데 값). 밤에는 노출이 크게 열려 작은 값도 밝다 */
const WINDOW = 0.0042

/**
 * 밤의 창 하나. key = 창마다 실어 둔 임의 값(0~255의 255분의 1).
 * 실제 아파트처럼 켜진 창의 비율이 동네와 시간에 따라 다르고(천천히 바뀌는 잡음), 집마다 등의 색과 밝기가 다르다.
 * 커튼 뒤의 어두운 불빛이 많고 거실 등이 다 켜진 밝은 창은 드물다. 값 하나에서 서로 엮이지 않은 난수 셋을 만들어 쓴다.
 */
export const nightWindow = (key: N): N => {
  const pick = (k: number, shift: number) => fract(key.mul(255).round().add(shift).mul(k))
  const lively = area.noise.sample(positionWorld.xz.mul(0.0019)).x.smoothstep(0.25, 0.75)
  const on = step(pick(0.61803, 0.3), mix(float(0.2), float(0.5), lively))
  const level = pick(0.41421, 0.7)
  const bright = level.mul(level).mul(level).mul(2.6).add(level.mul(0.7)).add(0.16)
  // 커튼을 지난 빛은 등의 색보다 누렇다
  return (
    mix(lampOf(pick(0.73205, 0.1)), vec3(1, 0.74, 0.46), 0.3)
      .mul(on)
      .mul(bright)
      .mul(WINDOW)
      .mul(world.night)
      // 창이 화소보다 작아지면 어두운 벽과 섞여 동네가 꺼진 듯 보인다. 눈과 사진은 그 불빛을 번진 점으로 본다(연출)
      .mul(smoothstep(200, 2200, positionWorld.sub(cameraPosition).length()).mul(1.6).add(1))
  )
}
/** 켜진 가로등 판의 휘도. 실내의 LED 판(0.22)보다 밝아 번짐이 걸린다 */
const GLOW = 0.2

/** 굽기 전의 어림값: 창으로 드는 하늘빛과 실내등이 방을 고르게 채운다고 본다 */
const UNBAKED = [0.14, 0, 0.018]

/** 방마다 등의 밝기가 조금씩 다르다. 밤에 밖에서 본 창들이 한 색으로 칠한 것처럼 보이지 않게 한다 */
export const roomLamp = (id: number) => 0.55 + ((id * 0.618034) % 1) * 0.55

/** 블라인드의 천을 지나는 빛: 하늘빛(막힘 없는 수평면에 견준 몫)과 해의 몫 */
const BLIND = { sky: 0.16, sun: 0.1 }

/** 방 번호의 수(한 바이트에 담는다) */
const ROOMS = 256

/** 한 층의 방을 그리는 재질 한 벌 */
export interface RoomMaterials {
  /** 벽, 바닥, 천장처럼 빛 지도가 있는 면 */
  solid: MeshPhysicalNodeMaterial
  /** 가구처럼 자리만 여러 번 찍는 것(shared/scene/instance-field). 방 번호를 인스턴스 색의 알파에서 읽고, 빛 지도 없이 방의 평균을 쓴다 */
  loose: MeshPhysicalNodeMaterial
  /** 빛나는 면(LED 판) */
  glow: MeshBasicNodeMaterial
  /** 방마다 켜진 등의 밝기(꺼졌으면 0). 방 번호가 자리다 */
  on: number[]
  /** 방마다 창으로 드는 빛의 몫(1 = 구운 그대로). 블라인드를 내리면 준다 */
  open: number[]
  /** 빛 지도가 없는 것(움직이는 부품, 표지판)의 재질에 그 방의 평균 빛을 물린다. extra = 스스로 내는 빛, gain = 평균에 곱하는 그 자리의 몫(세 값) */
  light(m: MeshPhysicalNodeMaterial, albedo: N, roomId: N, extra?: N, gain?: N): void
  /** 층 하나의 구운 빛을 물린다. origin = 건물 원점(세계 좌표의 x, 바닥의 높이, z) */
  bind(baked: BakedLight, origin: number[]): void
}

/**
 * 방 안의 재질 한 벌. 지붕 아래라 하늘빛을 구운 값으로 받는다.
 * 빛 지도가 있는 면(바닥, 벽, 천장)은 제 자리의 값을, 없는 것(가구, 벽에 붙은 설비)은 방의 빛 격자를 제 자리와 법선으로 읽는다. 창가의 책상이 안쪽의 책상보다 밝다.
 * 햇빛의 직접광만 실시간 그림자로 받고, 되비친 햇빛과 실내등은 구운 값에 지금의 세기를 곱한다.
 *
 * 층마다 새로 만들지 않고 한 벌을 돌려쓴다(bind로 빛 지도와 방의 값만 바꾼다). 배열의 길이도 고정이다.
 * 층마다 셰이더가 달라지면 층을 받을 때마다 새로 컴파일하느라 화면이 멈칫한다.
 */
export const createRoomMaterials = (table: MaterialInfo[], maps: SurfaceMaps, ctx: CampusContext, room: RoomLight): RoomMaterials => {
  const blank = new DataTexture(new Uint8Array(4), 1, 1)
  blank.needsUpdate = true
  const map = texture(blank, attribute('uv1', 'vec2'))
  const scale = uniform(new Vector3(1, 1, 1))
  /** 빛 지도의 한 변의 역수와 바닥의 높이 */
  const page = uniform(new Vector2(1, 0))
  // 방마다 셋: 평균과 격자의 가로 화소 수, 세계 좌표를 격자의 가로 자리로 옮기는 식(x, z, 상수)과 첫 화소, 세로도 같다. 묶음을 하나로 두어 유니폼 묶음의 수를 늘리지 않는다
  const values = Array.from({ length: ROOMS * 3 }, () => new Vector4())
  const on = Array.from({ length: ROOMS }, () => 1)
  const open = Array.from({ length: ROOMS }, () => 1)
  const valueAt = uniformArray(values)
  const onAt = uniformArray(on)
  const openAt = uniformArray(open)
  const cloth = table.findIndex((t) => t.name === 'fabric_blind')
  const meanAt = (roomId: N): N => valueAt.element(roomId.mul(3))
  /** 방 안을 흐릿하게 비친 모습: 위는 등과 흰 천장, 아래는 어두운 바닥. 금속과 광택면에만 쓴다 */
  const surround = (): N => {
    const r = reflect(normalize(positionWorld.sub(cameraPosition)), normalWorld)
    return smoothstep(-0.5, 0.75, r.y).mul(0.55).add(0.2)
  }
  /** 구운 세 몫(v)에 지금의 세기를 곱해 재질에 물린다 */
  const shine = (m: MeshPhysicalNodeMaterial, albedo: N, roomId: N, v: N, extra?: N, own?: { metal: N; rough: N }) => {
    const daylight = openAt.element(roomId)
    // 사진기는 흰 벽을 희게 맞춘다. 창으로 든 하늘빛의 푸른 기를 조금 덜어 낸다
    m.envNode = (ctx.skyLight(vec2(v.x.mul(daylight)), true) as N).mul(vec3(1.13, 1, 0.84)) as never
    // 되비친 햇빛은 늦은 오후의 해로 구웠다. 한낮과 밤에는 뺀다
    const sun = vec3(world.sunLight).mul(v.y).mul(daylight).mul(world.sunUp).mul(world.noon.oneMinus()).mul(world.night.oneMinus())
    const lamps = vec3(1, 0.94, 0.86)
      .mul(v.z.mul(Math.PI * LAMP))
      .mul(room.level)
      .mul(onAt.element(roomId))
      .mul(litLate(seedOfRoom(roomId), room.peek))
    const light = sun.add(lamps).div(Math.PI).toVar()
    let back: N = albedo.mul(light)
    if (own) {
      const seen = surround().toVar()
      const facing = normalWorld.dot(normalize(cameraPosition.sub(positionWorld))).abs()
      // 매끈한 면은 비스듬히 볼수록 방을 비춘다. 거친 면은 그만큼 덜하다
      const fresnel = float(0.04).add(facing.oneMinus().pow(5).mul(0.6)).mul(own.rough.oneMinus().max(0)).mul(own.metal.oneMinus())
      back = back.mul(mix(float(1), seen, own.metal)).add(light.mul(seen).mul(fresnel))
    }
    m.emissiveNode = extra ? back.add(extra) : back
  }
  /** 종이처럼 얇은 것은 방의 평균을 받는다. 위를 본 면이 더 밝다(등과 하늘빛이 위와 옆에서 온다) */
  const meanOf = (roomId: N): N => vec4(meanAt(roomId).xyz.mul(normalWorld.y.mul(0.35).add(0.75)), 0)
  /** 방의 빛 격자를 화소의 자리와 법선으로 읽는다(stands = 바닥에 선 가구). 여섯 쪽 가운데 법선이 향한 세 쪽을 제곱한 몫으로 섞는다 */
  const probeOf = (roomId: N, stands = false): N => {
    const k = roomId.mul(3).toVar()
    const gu = valueAt.element(k.add(1)).toVar()
    const gv = valueAt.element(k.add(2)).toVar()
    const p = positionWorld
    const span = vec2(valueAt.element(k).w, gv.w.fract().mul(1024)).round()
    const at = vec2(p.x.mul(gu.x).add(p.z.mul(gu.y)).add(gu.z), p.x.mul(gv.x).add(p.z.mul(gv.y)).add(gv.z)).clamp(vec2(0), span.sub(1).max(0))
    const corner = vec2(gu.w, gv.w.floor()).add(0.5).add(at).toVar()
    const read = (col: N, row: N): N => {
      const s = map.sample(corner.add(vec2(col, row).mul(span)).mul(page.x)).level(0)
      return s.mul(s).rgb
    }
    const n = normalWorld
    const side = vec2(n.x.mul(gu.x).add(n.z.mul(gu.y)).div(gu.xy.length().max(1e-6)), n.x.mul(gv.x).add(n.z.mul(gv.y)).div(gv.xy.length().max(1e-6)))
    // 칸의 차례: 위, 아래, +u / -u, +v, -v
    const up = read(select(n.y.greaterThan(0), float(0), float(1)), float(0))
    const u = read(select(side.x.greaterThan(0), float(2), float(0)), select(side.x.greaterThan(0), float(0), float(1)))
    const v = read(select(side.y.greaterThan(0), float(1), float(2)), float(1))
    const w = vec3(n.y.mul(n.y), side.x.mul(side.x), side.y.mul(side.y))
    const e = up.mul(w.x).add(u.mul(w.y)).add(v.mul(w.z)).div(w.x.add(w.y).add(w.z).max(1e-4))
    // 격자는 책상 높이다. 그 아래의 다리와 옆판은 상판과 이웃 가구에 가려 어둡다
    const low = stands ? smoothstep(0, 0.8, p.y.sub(page.y)).mul(0.42).add(0.58) : float(1)
    const baked = e.mul(scale).mul(low)
    return select(span.x.greaterThan(0.5), vec4(baked, 0), meanOf(roomId))
  }
  const make = (instanced: boolean) => {
    const m = new MeshPhysicalNodeMaterial()
    m.name = instanced ? 'campus-furniture' : 'campus-interior'
    const own = applySurface(m, table, maps, instanced)
    let albedo = own.albedo
    let roomId: N = int(own.mat.y)
    if (instanced) {
      const t = instanceTransform()
      m.positionNode = t.position
      m.normalNode = t.normal
      albedo = own.albedo.mul(select(own.fixed, vec3(1), t.color)).toVar('tinted')
      m.colorNode = albedo
      roomId = flat(attribute('iColor', 'vec4').a.mul(255).round()).toInt()
    }
    let v: N = instanced
      ? probeOf(roomId, true)
      : Fn(() => {
          const out = vec4(0).toVar()
          If(float(own.mat.z).greaterThan(0.5), () => {
            const s = map.sample(attribute('uv1', 'vec2')).level(0)
            out.assign(s.mul(s).mul(vec4(scale, 0)))
          }).Else(() => {
            out.assign(probeOf(roomId))
          })
          return out
        })()
    v = v.toVar('baked')
    let extra: N = albedo.mul(own.glow).div(world.exposure).mul(room.lamps)
    if (instanced) {
      // 블라인드의 천은 창밖의 하늘과 해를 비춰 낸다. 뒤(+x)가 창 쪽이다
      const isCloth = int(own.mat.x).equal(int(cloth)).toFloat()
      // 내린 블라인드가 방을 어둡게 하는 몫(open)은 천 스스로에는 걸리지 않는다
      v = v.add(vec4(isCloth.mul(BLIND.sky).div(openAt.element(roomId).max(0.05)), 0, 0, 0))
      const sun = vec3(world.sunLight)
        .mul(world.sunUp)
        .mul(normalWorld.dot(world.sunDir).negate().max(0))
        .mul(bakedSun(positionWorld.sub(normalWorld.mul(2.6))))
      extra = extra.add(albedo.mul(sun).mul(isCloth.mul(BLIND.sun / Math.PI)))
    }
    shine(m, albedo, roomId, v, extra, own)
    return m
  }
  return {
    solid: make(false),
    loose: make(true),
    glow: createEmitMaterial(room, onAt),
    on,
    open,
    light: (m, albedo, roomId, extra, gain) => shine(m, albedo, int(roomId), gain ? meanOf(int(roomId)).mul(vec4(gain, 1)) : meanOf(int(roomId)), extra),
    bind(baked, origin) {
      map.value = baked.map
      scale.value.set(baked.scale[0], baked.scale[1], baked.scale[2])
      page.value.set(1 / ((baked.map.image as { width: number }).width || 1), origin[1])
      for (let i = 0; i < ROOMS; i++) {
        const r = baked.rooms[i] ?? UNBAKED
        const q = baked.probes?.[i]
        values[i * 3].set(r[0], r[1], r[2], q ? q.n[0] : 0)
        if (!q) {
          values[i * 3 + 1].set(0, 0, 0, 0)
          values[i * 3 + 2].set(0, 0, 0, 0)
          continue
        }
        const [ux, uz] = q.u
        const [ox, oz] = [q.o[0] + origin[0], q.o[1] + origin[2]]
        // 세로축은 가로축을 위에서 보아 시계 방향으로 90도 돌린 쪽이다
        const [vx, vz] = [-uz, ux]
        const [su, sv] = [1 / q.step[0], 1 / q.step[1]]
        values[i * 3 + 1].set(ux * su, uz * su, -(ox * ux + oz * uz) * su, q.at[0])
        values[i * 3 + 2].set(vx * sv, vz * sv, -(ox * vx + oz * vz) * sv, q.at[1] + q.n[1] / 1024)
      }
      on.forEach((_, i) => (on[i] = roomLamp(i)))
      open.fill(1)
    },
  }
}

/**
 * 유리. 비친 하늘은 프레넬 반사율만큼 그대로 더하고, 뒤의 것은 투과율만큼 남긴다(미리 곱한 알파).
 * 흔한 알파 섞기로는 반사까지 알파에 눌려 유리가 비닐처럼 보인다.
 */
export const createGlassMaterial = (ctx: CampusContext) => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-glass'
  m.transparent = true
  m.depthWrite = false
  m.side = DoubleSide
  m.blending = CustomBlending
  m.blendSrc = OneFactor
  m.blendDst = OneMinusSrcAlphaFactor
  const col = varying(attribute('col', 'vec4'))
  const tint = col.rgb.mul(col.rgb)
  const view = normalize(positionWorld.sub(cameraPosition))
  const n = normalize(normalWorld.mul(dot(normalWorld, view).sign().negate()).add(paneWarp(positionWorld))).toVar()
  const cos = dot(n, view).negate().clamp(0, 1)
  // 판유리의 수직 반사율 약 8%(앞뒤 두 면)
  const fresnel = float(0.08).add(float(0.92).mul(cos.oneMinus().pow(5)))
  const r = reflect(view, n)
  const around = surroundings(positionWorld, r).toVar()
  const sky = mix((ctx.skyRadiance(r, float(0.03)) as N).rgb, around.rgb, around.a)
  // 투과: 유리색만큼 어두워진다. 색 유리의 물든 빛은 약하게 더한다
  const through = fresnel.oneMinus().mul(dot(tint, vec3(0.3333)).mul(0.5).add(0.5))
  m.colorNode = vec4(
    sky
      .mul(fresnel)
      .add(tint.mul(0.004).mul(world.daylight))
      .add(sunGlint(positionWorld, n, view)),
    1,
  )
  m.opacityNode = through.oneMinus()
  return m
}

/** 스스로 빛나는 면(LED 판). 색은 번짐이 걸리도록 선형 휘도로 낸다. */
export const createEmitMaterial = (room: RoomLight, on: N = null) => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-emit'
  const col = varying(attribute('col', 'vec4'))
  // 방 번호는 색의 알파에 있다
  const id = flat(col.a.mul(255).round().toUint())
  const own = on ? on.element(id).mul(litLate(seedOfRoom(id), room.peek)) : float(1)
  // 꺼진 판은 빛을 내지 않는 흰 판이다. 밤에는 노출이 열려 작은 값도 빛나 보이므로 낮빛을 따라 어둡게 한다
  m.colorNode = col.rgb.mul(col.rgb).mul(mix(mix(float(0.000015), float(0.004), world.daylight), float(LED).mul(room.level), room.lamps.mul(own.min(1))))
  return m
}
