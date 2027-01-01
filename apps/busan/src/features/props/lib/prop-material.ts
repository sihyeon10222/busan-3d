import { MeshStandardNodeMaterial, Vector3 } from 'three/webgpu'
import { SHRINK, applyCityLight } from '../../city'
import { bump } from '../../../shared/tsl/math'
import { movedPosition } from '../../../shared/tsl/motion'
import { PACKED } from '../../../shared/tsl/packed'
import { instanceTransform } from '../../../shared/scene/instance-field'
import {
  abs,
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  int,
  mix,
  normalView,
  normalWorld,
  normalize,
  positionView,
  positionWorld,
  reflect,
  screenCoordinate,
  select,
  smoothstep,
  uniform,
  uniformArray,
  varying,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { bakedSun, cityUv, maps, world } from '../../../shared/tsl/world'
import { ROCK_BIT } from './prop-assets'

/** 그림자를 그릴 때는 cameraPosition이 해의 자리가 되므로 눈의 자리를 따로 둔다. index.ts가 매 프레임 옮긴다. */
export const eye = uniform(new Vector3())

/** 그리는 거리의 배율(품질 x 망원). InstanceField.distance와 같은 값이어야 한다 */
export const zoom = uniform(1)

/** 인스턴스 색의 네 번째 바이트에 담는 깃발 */
export const FLAG = { brake: 1, driving: 2, yard: 4 } as const

/** 밤새 켜 두는 항만 작업등이 크레인에 주는 복사조도(연출값). 가로등 지도의 투광등은 바닥 가까이만 비추고 위로 갈수록 옅어진다 */
const YARD = vec3(1, 0.87, 0.68).mul(0.006)
/** 컨테이너는 바닥에 쌓여 지도의 투광등도 함께 받는다. 여기서는 윗단이 새까매지지 않을 만큼만 더한다 */
const YARD_FILL = 0.4

/** 밤에 등의 발광이 그대로 보이는 노출의 상한. 이보다 열린 자리에서는 그만큼 누른다 */
const DAZZLE = 90

/**
 * 발광 번호별 색과 세기. 번호는 scripts/web/export_props.py의 E와 같다.
 * 세기는 원본의 nits(q) = q / 683 * 0.045. 밤에는 노출이 6.6스톱 열리므로 세기를 줄여야 색이 남는다.
 */
const EMIT: { rgb: [number, number, number]; day: number; night: number }[] = [
  { rgb: [0, 0, 0], day: 0, night: 0 },
  { rgb: [1, 0.93, 0.8], day: 0.1647, night: 0.075 },
  { rgb: [1, 0.03, 0.02], day: 0.004, night: 0.0025 },
  { rgb: [1, 0.8, 0.3], day: 0.0264, night: 0.012 },
  { rgb: [1, 1, 1], day: 0.1977, night: 0.05 },
  { rgb: [1, 0.93, 0.8], day: 0.1647, night: 0.09 },
  { rgb: [0.6, 0.02, 0.01], day: 0.0593, night: 0.05 },
  { rgb: [1, 0.93, 0.8], day: 0, night: 0.11 },
  { rgb: [1, 0.8, 0.52], day: 0, night: 0.02 },
]
const LAMP = 1
const TAIL = 2
const SIGNAL = 4
const HEAD = 5

/** 원본 simple()의 색 얼룩(노이즈 0.9/m, 폭 25%) */
const mottle = (): N =>
  maps.noise
    .sample(vec3(positionWorld.x.add(positionWorld.y), positionWorld.z.sub(positionWorld.y), 0).xy.mul(0.9 / 4))
    .x.mul(0.25)
    .add(0.875)

/**
 * 바위의 결(0~1, 가운데 0.5). 절벽은 옆으로 층이 지고 위아래로 갈라진다. 큰 바위섬은 면 하나가 2m라 결이 없으면 접은 종이처럼 보인다.
 * 옆으로 도는 자리마다 무늬가 늘어지지 않게 동서와 남북으로 두 번 읽어 섞는다.
 */
const grain = (): N => {
  const p = positionWorld
  const bed = p.y.add(p.x.mul(0.22)).add(p.z.mul(0.13))
  const layers = maps.noise.sample(vec3(p.x.add(p.z).mul(0.05), bed.mul(0.21), 0).xy).x
  const cracks = maps.noise.sample(vec3(p.x.sub(p.z.mul(0.7)).mul(0.17), bed.mul(0.045), 0).xy).y
  const grit = maps.noise.sample(vec3(p.x.add(p.y.mul(0.6)), p.z.sub(p.y.mul(0.8)), 0).xy.mul(0.31)).z
  return layers.mul(0.45).add(cracks.mul(0.3)).add(grit.mul(0.25))
}

/** 옷의 잔주름(높이 m). 사선으로 늘어진 결을 두 방향으로 겹친다 */
const creases = (p: N): N => {
  const side = p.z.add(p.x.mul(0.6))
  const a = maps.noise.sample(vec3(side.mul(0.5).add(p.y.mul(0.5)), p.y.mul(1.5).sub(side.mul(0.4)), 0).xy).x
  const b = maps.noise.sample(vec3(side.mul(0.9).sub(p.y.mul(0.7)), p.y.mul(2.2), 0).xy).y
  return a.mul(0.009).add(b.mul(0.004))
}

/** 인스턴스 속성으로 정점을 옮기는 노드들. 걷는 사람처럼 자리를 달리 계산하는 것은 제 것을 넘긴다 */
export interface PropTransform {
  position: N
  /** 한 프레임 전의 자리. 움직이는 것은 반드시 준다. 여기서 정하지 않으면 아래의 movedPosition이 지금 자리로 덮어, 시간 누적이 몸을 뒤의 벽과 섞는다 */
  before?: N
  normal: N
  /** 인스턴스 색(선형) */
  color: N
  /** 인스턴스마다 다른 0~1 값 */
  random: N
  /** 물체 밑동의 자리. 없으면 인스턴스 자리 */
  anchor?: N
  /** 세로 배율. 없으면 인스턴스 배율 */
  tall?: N
  /** 원형 좌표의 자리(m). 있으면 천에 잔주름을 새긴다 */
  cloth?: N
  /** 화소가 남는 몫(0~1). 있으면 점묘로 옅게 지운다 */
  seen?: N
}

/**
 * 부품 전체가 나눠 쓰는 재질 하나. 색·거칠기·금속·발광은 모두 정점에 들어 있다.
 * crag = 큰 바위섬의 재질. 결을 그림에서 세 번 더 읽어 새기므로, 다른 부품(테트라포드와 작은 바위까지)은 쓰지 않는다
 */
export const createPropMaterial = (t: PropTransform = instanceTransform(), name = 'props', crag = false) => {
  const m = new MeshStandardNodeMaterial()
  m.name = name
  const at = t.anchor ?? attribute('iPos', 'vec4').xyz
  const extra = attribute('srf', 'vec4').w.mul(255).round()
  const isRock = select(extra.greaterThan(ROCK_BIT - 0.5), float(1), float(0))
  const reach = extra.mod(ROCK_BIT).pow(2).mul(zoom)
  // 사라지는 거리에 다가가면 제자리에서 줄어들어, 칸째로 꺼질 때 튀지 않는다
  const gone = smoothstep(reach.mul(SHRINK), reach, at.sub(eye).length()).mul(select(reach.greaterThan(1), float(1), float(0)))
  m.positionNode = movedPosition(mix(t.position, at, gone), mix(t.before ?? t.position, at, gone))
  const col = varying(attribute('col', 'vec4'))
  const srf = varying(attribute('srf', 'vec4'))
  // 정점에서 화소로 넘기는 값은 16개가 한도다. 물체마다 같은 값 넷을 하나로 묶는다
  const kept = varying(vec4(attribute('srf', 'vec4').z.mul(255).round(), attribute('iColor', 'vec4').w.mul(255).round(), isRock, t.seen ?? 1)).setInterpolation(
    'flat',
  )
  const code = kept.x
  const flag = kept.y
  const is = (k: number): N => select(code.sub(k).abs().lessThan(0.5), float(1), float(0))
  const brake = flag.mod(2).toVar()
  const driving = flag.div(2).floor().mod(2).toVar()
  // 바위와 테트라포드는 물에 잠기는 아래쪽이 젖어 어둡고, 서로 겹친 틈에는 하늘빛이 덜 든다
  const rock = kept.z
  const low = varying(t.position.y.sub(at.y).div(t.tall ?? attribute('iScale', 'vec4').y))
  const stain = mottle().toVar('mottle')
  const wet = smoothstep(0.25, 0.9, positionWorld.y.add(stain.sub(1).mul(3)))
    .oneMinus()
    .mul(rock)
    .toVar()
  const texture = crag ? grain().toVar('rockGrain') : null
  const albedo = col.rgb
    .mul(col.rgb)
    .mul(mix(vec3(1), t.color, col.a))
    .mul(stain)
    .mul(texture ? smoothstep(0.22, 0.72, texture).mul(0.85).add(0.5) : float(1))
    .mul(t.random.mul(0.12).add(0.94))
    .mul(wet.mul(-0.58).add(1))
    .toVar('propColor')
  const rgb = uniformArray(EMIT.map((e) => new Vector3(...e.rgb)))
  const power = uniformArray(EMIT.map((e) => new Vector3(e.day, e.night, 0)))
  const q = power.element(int(code)).toVar()
  let k: N = mix(q.x, q.y, world.night)
  // 가로등과 전조등은 한낮에 꺼지고, 세워 둔 차는 등을 켜지 않는다
  k = k.mul(mix(float(1), world.noon.oneMinus(), is(LAMP).add(is(HEAD))))
  k = k.mul(mix(float(1), driving, is(HEAD))).mul(mix(float(1), mix(float(1), mix(float(40), float(5), world.night), brake), is(TAIL)))
  k = k.mul(mix(float(1), mix(float(1), driving, world.night), is(TAIL)))
  // 부두와 골목의 밤 노출은 상공의 몇 배로 열린다. 상공에 맞춘 등을 그대로 두면 배와 뒤의 도시까지 하얗게 번진다
  k = k.mul(mix(float(1), float(DAZZLE).div(world.exposure).min(1), smoothstep(0, 0.6, world.night)))
  const glow = rgb
    .element(int(code))
    .mul(mix(vec3(1), t.color, is(SIGNAL)))
    .mul(k)
  const yard = YARD.mul(flag.div(FLAG.yard).floor().mod(2)).mul(world.night).mul(albedo).div(Math.PI)
  m.colorNode = albedo
  if (t.seen) {
    // 시간 누적이 점묘를 고르게 섞으므로 투명 재질로 바꾸지 않아도 옅어진다
    const p = screenCoordinate.xy.floor()
    const grain = p.x.mul(0.06711056).add(p.y.mul(0.00583715)).fract().mul(52.9829189).fract()
    m.maskNode = grain.lessThan(kept.w)
  }
  const folds = t.cloth && creases(t.cloth).mul(smoothstep(0.8, 0.86, srf.x))
  // 요철의 깊이 0.55m. 멀리서는 화소 하나가 결보다 커져 기울기가 저절로 고르게 섞인다
  m.normalNode = texture ? bump(texture.mul(0.55), t.normal, positionView) : folds ? bump(folds, t.normal, positionView) : t.normal
  m.roughnessNode = mix(srf.x, float(0.35), wet)
  m.metalnessNode = srf.y
  // 길 위의 차 유리는 지평선 노을 대신 건너편 건물을 비춘다. 낮은 하늘이 막힌 만큼 반사를 줄인다
  const glass = smoothstep(0.06, 0.2, srf.x).oneMinus()
  const mirrored = reflect(normalize(positionWorld.sub(cameraPosition)), normalWorld).y
  const open = maps.horizon.sample(cityUv()).r
  const reflected = mix(open.mul(open), float(1), smoothstep(0.02, 0.45, mirrored))
  m.aoNode = mix(float(1), smoothstep(-1.1, 1.1, low).mul(0.7).add(0.3), rock).mul(mix(float(1), reflected, glass))
  applyCityLight(m as never, albedo, glow.add(yard))
  return m
}

/** 컨테이너: 상자 면에 골판, 문, 테두리를 식으로 그린다. panel = (가로 m, 세로 m, 폭, 높이) x 100 */
export const createContainerMaterial = () => {
  const m = new MeshStandardNodeMaterial()
  m.name = 'containers'
  const col = varying(attribute('col', 'vec4'))
  const kind = varying(attribute('col', 'vec4').w.mul(255).round()).setInterpolation('flat')
  const pn = varying(attribute('panel', 'vec4').mul(PACKED[16] / 100))
  const u = pn.x
  const v = pn.y
  const isEnd = select(kind.equal(1), float(1), float(0)).toVar()
  const isTop = select(kind.equal(2), float(1), float(0)).toVar()
  const px = abs(dFdx(u))
    .add(abs(dFdy(u)))
    .max(abs(dFdx(v)).add(abs(dFdy(v))))
    .toVar()
  const rim = u
    .min(pn.z.sub(u))
    .min(v.min(pn.w.sub(v)))
    .toVar()
  const inside = smoothstep(0.1, 0.13, rim).toVar()
  const near = smoothstep(0.04, 0.11, px).oneMinus().toVar()
  const wave = u
    .mul(mix(float((2 * Math.PI) / 0.28), float((2 * Math.PI) / 0.36), isTop))
    .sin()
    .toVar()
  const groove = wave.mul(inside).mul(near).mul(isEnd.oneMinus())
  // 문 쪽: 가운데 틈과 잠금대 네 줄
  const half = u.sub(pn.z.mul(0.5)).abs().toVar()
  const line = (at: number, w: number): N => smoothstep(w, w * 0.5, half.sub(at).abs())
  const seam = line(0, 0.03).mul(isEnd).mul(near)
  const bars = line(0.35, 0.05).add(line(0.85, 0.05)).mul(isEnd).mul(near).mul(inside)
  const dirt = maps.noise.sample(vec3(positionWorld.x.add(positionWorld.z).mul(0.7), positionWorld.y.mul(0.16), 0).xy.mul(0.5)).z
  const id = varying(attribute('col', 'vec4').x.mul(91.7).add(attribute('panel', 'vec4').z.mul(PACKED[16]))).setInterpolation('flat')
  const paint = col.rgb.mul(col.rgb).mul(mottle())
  let c: N = paint.mul(groove.mul(0.2).add(1)).mul(mix(float(0.8), float(1), mix(float(1), inside, near)))
  c = mix(c, vec3(0.05), seam.mul(0.8))
  c = mix(c, vec3(0.42), bars.mul(0.55))
  c = c
    .mul(float(1).sub(smoothstep(0.52, 0.8, dirt).mul(0.28)))
    .mul(id.fract().mul(0.06).add(0.97))
    .toVar('containerColor')
  m.colorNode = c
  m.roughnessNode = float(0.45)
  m.metalnessNode = float(0)
  m.normalNode = bump(groove.mul(0.017).add(inside.mul(near).mul(-0.012)), normalView, positionView)
  // 컨테이너끼리 만드는 그늘은 도시의 그늘 맵에 없어 면마다 구워 왔다. 실시간 그림자가 닿지 않는 먼 곳에서만 햇빛을 덜어 낸다
  const light = varying(attribute('light', 'vec4'))
  const seen = mix(light.y, smoothstep(0.15, 0.5, light.x), world.noon)
  // 실시간 그림자가 남아 있는 거리에서 햇빛을 또 빼면 음수가 되므로 그림자가 끝난 뒤에 시작한다
  const far = smoothstep(world.shadowFar.mul(0.98), world.shadowFar.mul(1.15), positionWorld.sub(cameraPosition).length())
  const sun = vec3(world.hazeSun)
    .mul(4 * Math.PI)
    .div(vec3(0.66, 0.84, 1))
  const lost = sun.mul(normalWorld.dot(world.sunDir).max(0)).mul(bakedSun(positionWorld)).mul(seen.oneMinus()).mul(far).mul(c).div(Math.PI)
  const spots = maps.noise.sample(positionWorld.xz.div(150)).y.mul(1.6).add(0.2)
  const yard = YARD.mul(YARD_FILL).mul(world.night).mul(light.x).mul(spots).mul(c).div(Math.PI)
  applyCityLight(m as never, c, yard.sub(lost))
  m.aoNode = light.x
  return m
}
