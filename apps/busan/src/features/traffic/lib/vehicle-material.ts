import { MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, type DataArrayTexture, type Scene } from 'three/webgpu'
import { applyCityLight } from '../../city'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  attribute,
  cameraPosition,
  cos,
  dot,
  float,
  fract,
  mix,
  normalLocal,
  normalWorld,
  positionGeometry,
  positionWorld,
  reflect,
  screenCoordinate,
  select,
  sign,
  sin,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { lampGloss, world } from '../../../shared/tsl/world'
import { CarSkyNode } from './car-sky-node'
import { KIND } from './vehicle-models'
import { FLAG } from './vehicle-stream'

/** 물체마다의 값. 흐르는 차(VehicleStream)와 멀리 세워 둔 차(InstanceField)가 다른 버퍼에서 읽는다 */
interface Placed {
  /** 차의 자리(세계 좌표) */
  at: N
  position: N
  normal: N
  /** 차체색(선형). 아래 셋은 정점 단계의 값이라 varying은 재질이 묶어서 넘긴다 */
  color: N
  /** 1 = 제동등을 켬, 2 = 세워 둔 차라 등을 모두 끔(vehicle-stream.ts의 FLAG) */
  flags: N
  /** 보이는 몫. 0~1이면 잡음이 그보다 작은 화소, 음수면 그 나머지 화소를 그린다 */
  show: N
}

const yes = (c: N): N => select(c, float(1), float(0))
const kindOf = () => attribute('surface', 'vec4').w.mul(127).round()
const flat = (n: N): N => varying(n).setInterpolation('flat')

/** 화소와 프레임마다 다른 고른 잡음(0~1). 시간 누적이 평균내면 반투명처럼 보인다 */
export const screenNoise = (): N => {
  const tick = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (frameId % 64) * 5.588238)
  return fract(fract(dot(screenCoordinate.xy.add(tick), vec2(0.06711056, 0.00583715))).mul(52.9829189))
}

const about = (v: N, yaw: N, pitch: N): N => {
  const x = v.x.mul(cos(pitch)).sub(v.y.mul(sin(pitch)))
  const y = v.x.mul(sin(pitch)).add(v.y.mul(cos(pitch)))
  return vec3(x.mul(cos(yaw)).add(v.z.mul(sin(yaw))), y, v.z.mul(cos(yaw)).sub(x.mul(sin(yaw))))
}

/** 바퀴를 굴리고 앞바퀴를 꺾는다. uv에 중심(x, 높이), par.z에 차 가운데에서의 거리가 들어 있다. */
const wheelTurn = (v: N, roll: N, steer: N, normal: boolean): N => {
  const cx = uv().x.mul(16).sub(8)
  const r = uv().y.mul(2)
  const cz = sign(positionGeometry.z).mul(attribute('par', 'vec4').z.mul(2))
  const a = roll.div(r.max(0.1))
  const o = normal ? vec3(0) : vec3(cx, r, cz)
  const q = v.sub(o)
  const x = q.x.mul(cos(a)).add(q.y.mul(sin(a)))
  const y = q.y.mul(cos(a)).sub(q.x.mul(sin(a)))
  const s = select(cx.greaterThan(0), steer, float(0))
  return vec3(x.mul(cos(s)).add(q.z.mul(sin(s))), y, q.z.mul(cos(s)).sub(x.mul(sin(s)))).add(o)
}

/** 매 프레임 채우는 버퍼(vehicle-stream.ts)를 읽는다. */
export const fromStream = (): Placed => {
  const now = attribute('iNow', 'vec4')
  const old = attribute('iOld', 'vec4')
  const pose = attribute('iPose', 'vec4')
  const paint = attribute('iPaint', 'vec4')
  const wheel = kindOf().sub(KIND.wheel).abs().lessThan(0.5)
  const moved = now.xyz.sub(old.xyz).length()
  const at = (p: N, spin: N) => about(select(wheel, wheelTurn(positionGeometry, spin, pose.z, false), positionGeometry), p.w, pose.x).add(p.xyz)
  const here = at(now, pose.y)
  const hidden = pose.w.abs().lessThan(0.004)
  return {
    at: now.xyz,
    position: movedPosition(select(hidden, now.xyz, here), select(hidden, now.xyz, at(old, pose.y.sub(moved)))),
    normal: transformNormalToView(varying(about(select(wheel, wheelTurn(normalLocal, pose.y, pose.z, true), normalLocal), now.w, pose.x)).normalize()),
    color: paint.rgb,
    flags: paint.w,
    show: pose.w,
  }
}

/** 세워 둔 차를 흐르는 묶음이 그리는 거리(m). 이 자리에서는 두 묶음이 같은 단계를 그리므로 섞지 않아도 이어진다 */
export const PARKED_NEAR = 125

/** 공용 InstanceField의 버퍼를 읽는다. 카메라에 가까운 차는 접어 없앤다. */
export const fromField = (inst: { position: N; normal: N }): Placed => {
  const at = attribute('iPos', 'vec4').xyz
  const paint = attribute('iColor', 'vec4').rgb
  return {
    at,
    // 이전 자리까지 함께 정해야 한다. inst.position이 정한 것은 갈래 안에 갇혀 시간 누적이 엉뚱한 화소를 끌어온다
    position: movedPosition(select(at.sub(cameraPosition).length().lessThan(PARKED_NEAR), at, inst.position)),
    normal: inst.normal,
    color: paint.mul(paint),
    flags: float(FLAG.parked),
    show: float(1),
  }
}

/** 그림자만 드리우는 상자의 재질. 화면 패스에서는 한 점으로 접힌다. 기울기 뒤의 세 값은 길이, 높이, 폭의 배율이다 */
export const createShadowMaterial = () => {
  const m = new MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false })
  m.name = 'car-shadow'
  const now = attribute('iNow', 'vec4')
  const pose = attribute('iPose', 'vec4')
  m.positionNode = now.xyz
  ;(m as unknown as { castShadowPositionNode: N }).castShadowPositionNode = about(positionGeometry.mul(pose.yzw), now.w, pose.x).add(now.xyz)
  return m
}

/** 차 유리 너머의 좌석과 옅은 하늘을 끄는 스위치. 0이면 새까만 유리가 하늘색을 그대로 비춘다 */
export const carCabin = uniform(1)

/** 세워 둔 차의 등에 곱하는 수. 0이면 끄고(기본), 1이면 전처럼 모두 켠다 */
export const carLampsParked = uniform(0)

/** 번호판 글자 한 벌이 그림에서 차지하는 폭(traffic_models.py의 208 / 1024) */
const PLATE_WIDTH = 208 / 1024

/** 등의 밝기(노출을 곱한 뒤의 값). 1이면 흰 종이, 9부터 번진다 */
const LAMP = { head: 9, headDay: 0.35, tail: 1.2, tailDay: 0.1, brake: 1.7, sign: 2.2, led: 3 }

export interface VehicleMaterialOptions {
  masks: DataArrayTexture
  scene: Scene
  place: Placed
  /** 잡음으로 화소를 버릴지. 버리는 재질은 가려진 면까지 모두 칠하므로 바뀌는 중인 차에만 쓴다 */
  dither: boolean
  /** 몇 화소로만 보이는 단계인지. 맑은 막과 등 속의 무늬를 뺀다 */
  far?: boolean
  name: string
}

/** 차 재질 하나. 단계와 종류마다 같은 그림(유리, 몰딩, 등, 띠)을 읽어 멀어져도 색이 이어진다. */
export const createVehicleMaterial = ({ masks, scene, place, dither, far, name }: VehicleMaterialOptions) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = name
  m.userData.switches = { carCabin, carLampsParked }
  m.positionNode = place.position
  m.normalNode = place.normal
  // 정점에서 화소로 넘기는 값은 16개가 한도라 네 개씩 묶는다
  const par = attribute('par', 'vec4')
  const fixed = flat(vec4(kindOf(), par.w.mul(255).round(), place.flags, place.show))
  const mixed = varying(vec4(place.color, positionGeometry.y))
  const skin = varying(vec4(uv(), par.xy))
  const kind = fixed.x
  const show = fixed.w
  const is = (k: number) => yes(kind.sub(k).abs().lessThan(0.5))
  const own = varying(attribute('col', 'vec4'))
  const base = own.rgb.mul(own.rgb)
  const body = is(KIND.body).toVar('carBody')
  const plate = is(KIND.plate).toVar('carPlate')
  const inst = is(KIND.inst)
  const cut = (x: N) => smoothstep(0.34, 0.66, x)
  // 번호판은 그림 한 장에 여러 벌이 나란히 적혀 있다(traffic_models.py의 plate_text). 차체색의 난수로 하나를 고른다
  const plates = (masks.userData as { plates?: number }).plates ?? 1
  const turn = flat(place.color.x.mul(9173).add(place.color.y.mul(3571)).fract().mul(plates).floor())
  const at = vec2(skin.x.add(plates > 1 ? turn.mul(PLATE_WIDTH).mul(plate) : 0), skin.y).toVar('carUv')
  const q = texture(masks, at)
    .depth(fixed.y.min(masks.image.depth - 1))
    .toVar('carMask')
  // 등 그림을 흐리게 한 번 더 읽어 가운데(전구)와 테두리(하우징)를 가른다. 한 색으로 칠하면 종이를 붙인 것 같다
  const soft = far
    ? vec4(1)
    : texture(masks, skin.xy)
        .depth(fixed.y.min(masks.image.depth - 1))
        .level(2.6)
        .mul(2)
        .sub(1)
        .toVar('carSoft')
  const glass = cut(q.r).mul(body).max(is(KIND.glass)).toVar('carGlass')
  const black = smoothstep(0.1, 0.75, q.g).mul(body.max(plate)).toVar('carBlack')
  const lampMask = q.b.mul(2).sub(1).toVar('carLamp')
  const rearMask = q.a.mul(2).sub(1).toVar('carRear')
  const head = cut(lampMask).mul(body).max(is(KIND.head)).toVar('carHead')
  const chrome = cut(lampMask.negate()).mul(body)
  const tail = cut(rearMask).mul(body).max(is(KIND.tail)).toVar('carTail')
  const band = cut(rearMask.negate()).mul(body)
  const paint = body.max(inst.mul(own.a)).toVar('carPaint')
  // 아래쪽은 길먼지로 조금 흐리다
  const dust = smoothstep(0.85, 0.2, mixed.w).mul(0.12).add(0.02)
  const coat = mix(mixed.rgb, vec3(0.165, 0.15, 0.128), dust)
  let c: N = mix(base, inst.mul(own.a).mul(coat).mul(base).add(body.mul(coat)), paint)
  c = mix(c, base, band)
  c = mix(c, vec3(0.42, 0.43, 0.44), chrome)
  c = mix(c, vec3(0.012, 0.012, 0.013), black)
  // 유리 너머의 차 안: 아래쪽은 좌석과 문짝의 어두운 회색, 위쪽은 천장 밑의 그늘. 새까만 바탕이면 비친 하늘색만 남아 남색 칠로 보인다
  const cabin = mix(vec3(0.075, 0.073, 0.07), vec3(0.036, 0.036, 0.037), smoothstep(0.95, 1.3, mixed.w))
  c = mix(c, mix(vec3(0.014, 0.017, 0.019), cabin, carCabin), glass)
  const bulb = mix(smoothstep(0.45, 0.95, soft.b), float(0.8), is(KIND.head)).toVar('carBulb')
  const glow = mix(smoothstep(0.35, 0.9, soft.a), float(0.8), is(KIND.tail)).toVar('carGlow')
  c = mix(c, mix(vec3(0.05, 0.052, 0.055), vec3(0.72, 0.73, 0.74), bulb), head)
  c = mix(c, mix(vec3(0.07, 0.004, 0.004), vec3(0.3, 0.01, 0.008), glow), tail)
  const color = vec3(c).toVar('carColor')
  m.colorNode = color
  const painted = paint.mul(black.oneMinus()).mul(glass.oneMinus()).mul(head.max(tail).oneMinus()).toVar('carPainted')
  m.roughnessNode = mix(mix(skin.z, float(0.34).add(dust.mul(0.6)), paint), mix(float(0.05), float(0.16), head), glass.max(head).max(tail))
  m.metalnessNode = mix(mix(skin.w, float(0.2), painted), float(0.75), chrome.max(head)).mul(glass.max(tail).oneMinus())
  if (!far) {
    // 도장 위의 맑은 막. 유리와 등은 그 자체가 매끈해서 두 겹으로 셈하지 않는다
    m.clearcoatNode = painted.mul(0.9)
    m.clearcoatRoughnessNode = float(0.04).add(dust.mul(0.6))
    // 따로 주지 않으면 막은 옮기기 전의 법선을 써서, 돌아선 차의 옆면이 통째로 회색 거울이 된다
    m.clearcoatNormalNode = place.normal
  }
  m.envNode = new CarSkyNode(scene, place.at, glass.mul(carCabin)) as never
  const night = world.night
  // 세워 둔 차는 밤에도 등이 꺼져 있다. 등갓은 그대로 두고 빛만 끈다
  const running = select(fixed.z.greaterThan(1.5), carLampsParked, float(1)).toVar('carRunning')
  const braking = fixed.z.mod(2)
  const lamps = vec3(1, 0.93, 0.82)
    .mul(head)
    .mul(bulb.mul(0.85).add(0.15))
    .mul(mix(float(LAMP.headDay), float(LAMP.head), night))
    .add(
      vec3(1, 0.018, 0.01)
        .mul(tail)
        .mul(glow.mul(0.75).add(0.25))
        .mul(mix(mix(float(LAMP.tailDay), float(LAMP.tail), night), float(LAMP.brake), braking)),
    )
    .add(base.mul(is(KIND.sign)).mul(mix(float(0.5), float(LAMP.sign), night)))
    .add(base.mul(is(KIND.led)).mul(LAMP.led))
  // 가로등 지도는 노면의 조도라 옆면이 많은 차에는 넘친다. 흰 차가 밤에 스스로 빛나는 듯 보이지 않게 덜 받는다
  let lit: N = lamps.mul(running).div(world.exposure)
  if (!far) {
    // 차창과 도장에 비친 거리의 불빛. 유리 너머 차 안에도 옅은 빛이 들어 새까만 구멍으로 보이지 않는다
    const eye = positionWorld.sub(cameraPosition).normalize()
    const facing = eye.dot(normalWorld).negate().saturate()
    const f = facing.oneMinus().pow(4).mul(0.9).add(0.08)
    lit = lit.add(lampGloss(positionWorld, reflect(eye, normalWorld)).mul(f.mul(glass.mul(1.3).add(painted.mul(0.7))).add(glass.mul(0.03))))
  }
  applyCityLight(m, color.mul(0.55), lit)
  if (dither) {
    const noise = screenNoise()
    m.maskNode = select(show.greaterThan(0), noise.lessThan(show), noise.greaterThan(show.negate()))
  }
  return m
}
