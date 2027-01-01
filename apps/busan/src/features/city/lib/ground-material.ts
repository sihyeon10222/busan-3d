import { DataArrayTexture, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { bump, hash3, stepBl } from '../../../shared/tsl/math'
import {
  abs,
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  max,
  mix,
  normalView,
  normalWorld,
  positionGeometry,
  positionView,
  positionWorld,
  saturate,
  smoothstep,
  texture,
  uint,
  uniform,
  uvec3,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { maps, world } from '../../../shared/tsl/world'
import { applyCityLight } from './facade-material'
import type { GroundData } from './ground-data'
import { createNearGroundMaterial } from './ground-near-material'
import { turfed } from './slope-turf'
import { WET_SAND_ROUGH, bedrock, near, noise, toned, yes } from './surface-common'

export interface GroundMaps {
  /** 가까운 타일의 1024 그림 */
  near: DataArrayTexture
  /** 모든 타일의 256 그림 */
  far: DataArrayTexture
  /** 가까운 타일의 분류·거리 그림. 있으면 가까운 지면이 분류별 무늬를 그린다 */
  data?: GroundData
}

/** 지면. 색은 타일마다 구운 그림, 가까이에서는 무늬를 곱하고 가파른 자연 지면은 바위로 바꾼다. */
export const createGroundMaterial = (g: GroundMaps, detailed: boolean) => {
  if (detailed && g.data) return createNearGroundMaterial(g.near, g.data)
  const m = new MeshPhysicalNodeMaterial()
  m.name = detailed ? 'ground' : 'ground-far'
  const layer = uniform(0).onObjectUpdate(({ object }: { object: { userData: { layer: number } } }) => object.userData.layer)
  const q = varying(vec2(positionGeometry.x.mul(1310.7).sub(150), positionGeometry.z.mul(1310.7).sub(1160).add(1000)).div(1000))
  const t = texture(detailed ? g.near : g.far, q).depth(layer)
  const P = positionWorld
  const p = P.xz
  const kind = t.a
  const natural = stepBl(kind, 0.93, 0.99)
  const sand = saturate(float(1).sub(abs(kind.sub(0.894)).div(0.06)))
  const n1 = noise('y', p, 0.33)
  const n2 = noise('z', p, 2.4)
  const k = near(100, 900)
  const a = maps.detailA.sample(p.div(11))
  const b = maps.detailB.sample(p.div(5))
  const paved = mix(a.r, maps.detailA.sample(p.div(6)).g, 0.5).mul(2)
  const rough = mix(mix(paved, b.r.mul(2), natural), maps.detailA.sample(p.div(9)).a.mul(2), sand)
  let c: N = toned(t.rgb, sand)
    .mul(mix(float(1), rough, k.mul(0.6)))
    .mul(mix(float(1), n2.mul(0.5).add(0.75), k.mul(natural)))
  const steep = stepBl(normalWorld.y.add(n1.sub(0.5).mul(0.16)), 0.84, 0.66).mul(natural)
  c = turfed(c, natural.oneMinus().mul(sand.oneMinus()), natural, n1, n2)
  c = mix(c, bedrock(P, n1, n2), steep)
  c = mix(c, vec3(0.03, 0.038, 0.028), stepBl(P.y, -0.4, -2.2)).toVar('groundColor')
  const wet = sand.mul(stepBl(P.y, 0.55, 0.05))
  m.colorNode = c
  m.roughnessNode = mix(float(0.9).sub(natural.oneMinus().mul(0.06)), float(WET_SAND_ROUGH), wet)
  m.specularColorNode = vec3(0.6)
  applyCityLight(m, c)
  return m
}

export const createWaterMaterial = () => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'water'
  const c = vec3(0.016, 0.026, 0.02)
  m.colorNode = c
  m.roughnessNode = float(0.08)
  applyCityLight(m, c)
  return m
}

/** 도시 범위 밖의 산줄기. 위성 색이 없어 높이로 숲과 시가지를 나눈다. */
export const createOuterMaterial = () => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'outer'
  const P = positionWorld
  const n = noise('x', P.xz, 0.002)
  const w = stepBl(P.y.add(n.sub(0.5).mul(60)), 18, 50)
  // 시가지의 지붕과 마당. 동서남북에 맞춘 45m 네모에 밝고 어두운 색을 번갈아 두면 산 너머에 흰 바둑판이 보인다(air 10).
  // 길 방향처럼 비스듬히 돌리고, 네모가 화소에 가까워지면 평균색으로 넘어간다
  const turned = vec2(P.x.mul(0.86).add(P.z.mul(0.51)), P.z.mul(0.86).sub(P.x.mul(0.51))).div(vec2(24, 34))
  const r = hash3(uvec3(uint(floor(turned.x).add(8192)), uint(floor(turned.y).add(8192)), uint(5)))
  const merged = smoothstep(0.15, 0.7, max(dFdx(turned).length(), dFdy(turned).length()))
  const block = stepBl(noise('y', P.xz, 0.0011), 0.46, 0.6)
  const town = mix(
    mix(vec3(0.062, 0.075, 0.036), vec3(0.1, 0.095, 0.058), noise('y', P.xz, 0.006)),
    mix(mix(vec3(0.17, 0.168, 0.16), vec3(0.07, 0.074, 0.072), yes(r.x.greaterThan(0.5))).mul(r.y.mul(0.6).add(0.7)), vec3(0.105, 0.108, 0.1), merged),
    block,
  )
  // 자료 밖의 산. 도시 안의 숲 덮개처럼 얼룩지고, 해를 등진 비탈은 어둡다(canopy-material의 paintFar와 같은 뜻)
  const patch = noise('y', P.xz, 0.004)
    .mul(0.6)
    .add(noise('x', P.xz, 0.013).mul(0.4))
    .toVar()
  const lee = smoothstep(-0.2, world.sunDir.y.mul(0.9).max(0.05), dot(normalWorld, vec3(world.sunDir)))
    .mul(0.6)
    .add(0.4)
  const wood = mix(vec3(0.02, 0.029, 0.02), vec3(0.042, 0.05, 0.028), smoothstep(0.25, 0.75, patch)).mul(lee)
  const c = mix(town, wood, w).mul(n.mul(0.5).add(0.75))
  m.colorNode = c
  m.roughnessNode = float(1)
  m.specularColorNode = vec3(0.2)
  return m
}

/** 띠 타일의 숲과 필지 무늬를 끄는 스위치. 0이면 갈래마다의 고른 색만 남는다 */
export const ringDetail = uniform(1)
/** 숲의 무늬를 만드는 칸: 수관 하나의 폭(m)과 요철의 높이(m) */
const RING_CROWN = { size: 7.5, height: 2.6 } as const

/**
 * 도시 범위 밖 띠 타일(scripts/tiles/ring_tiles.py)의 지면. 위성 색 그림이 없어 정점에 실린 땅의 갈래로 칠한다.
 * wall = (숲, 풀·밭, 포장의 밝기, 모래). 그림을 새로 묶지 않고 공용 무늬(noise, voro)로 수관과 필지를 그린다.
 */
export const createRingMaterial = () => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'outer-ring'
  m.userData.switches = { ringDetail }
  const P = positionWorld
  const p = P.xz
  const kind = varying(attribute('wall', 'vec4')).toVar('ringKind')
  const foot = max(dFdx(p).length(), dFdy(p).length()).toVar('ringFoot')
  const n1 = noise('x', p, 0.013).toVar()
  const n2 = noise('y', p, 0.09).toVar()
  // 정점 사이(20m, 50m)를 이은 경계는 자로 그은 듯하다. 잔무늬로 흔들어 숲이 나무 단위로 끝나게 한다
  const wood = smoothstep(0.35, 0.6, kind.x.add(n2.sub(0.5).mul(0.7))).toVar('ringWood')
  // 수관: 칸마다 밝기가 다르고 사이가 어둡다. 화소가 수관만큼 커지면 평균으로 넘어간다
  const shifted = p.add(vec2(n2.sub(0.5), n1.sub(0.5)).mul(9))
  const crown = maps.voro.sample(shifted.div(RING_CROWN.size * 24)).toVar('ringCrown')
  const fine = smoothstep(RING_CROWN.size * 0.25, RING_CROWN.size * 1.1, foot)
    .oneMinus()
    .mul(ringDetail)
    .toVar('ringFine')
  const dome = crown.z.mul(crown.z).oneMinus()
  // 솔숲은 짙고 푸르고 활엽수림은 누렇다. 수십~수백 m의 얼룩으로 섞는다
  const lean = smoothstep(0.35, 0.66, n1.add(crown.x.sub(0.5).mul(0.35).mul(fine)))
  const lee = smoothstep(-0.2, world.sunDir.y.mul(0.9).max(0.05), dot(normalWorld, vec3(world.sunDir)))
    .mul(0.6)
    .add(0.4)
  const leaf = mix(vec3(0.025, 0.038, 0.022), vec3(0.042, 0.054, 0.028), lean)
    .mul(mix(float(1), crown.y.mul(0.7).add(0.65).mul(dome.mul(0.75).add(0.42)), fine))
    .mul(n2.mul(0.5).add(0.75))
    .mul(lee)
    // 따로 선 나무(밝기 칸이 1)는 숲보다 볕을 많이 받는다. 숲과 같은 색이면 거리의 나무가 검은 점이 된다
    .mul(smoothstep(0.8, 1, kind.z).mul(0.9).add(1))
  // 포장한 땅: 필지마다 콘크리트와 아스팔트가 갈린다. 길 띠(밝기 0.25 아래)는 고르게 둔다
  const lot = maps.voro.sample(p.add(n2.mul(8)).div(24 * 19)).toVar()
  const street = smoothstep(0.24, 0.28, kind.z)
    .oneMinus()
    .mul(smoothstep(0.06, 0.12, kind.z))
  const each = smoothstep(4, 16, foot).oneMinus().mul(street.oneMinus()).mul(ringDetail)
  const paved = vec3(1, 0.985, 0.94)
    .mul(kind.z.mul(0.3))
    .mul(mix(float(1), lot.x.mul(0.3).add(0.85), each))
  const turf = mix(vec3(0.06, 0.077, 0.033), vec3(0.115, 0.104, 0.06), smoothstep(0.35, 0.65, noise('y', p, 0.02))).mul(kind.z.mul(0.9).add(0.55))
  let c: N = mix(paved, turf, smoothstep(0.3, 0.7, kind.y.add(n2.sub(0.5).mul(0.5))).mul(street.oneMinus()))
  c = mix(c, vec3(0.36, 0.3, 0.22), smoothstep(0.35, 0.65, kind.w))
  // 물가의 낮은 땅은 바위다. 비탈진 초록이 물에 그대로 잠기면 언덕이 물에 뜬 것처럼 보인다
  const shore = stepBl(P.y.add(n2.mul(5)), 7.5, 3.5).mul(smoothstep(0.3, 0.6, kind.x.add(normalWorld.y.oneMinus().mul(2))))
  const color = mix(mix(c, leaf, wood), bedrock(P, n1, n2), shore)
    .mul(stepBl(P.y, -0.6, 0.9).mul(0.55).add(0.45))
    .toVar('ringColor')
  m.colorNode = color
  m.roughnessNode = float(0.93)
  m.specularColorNode = vec3(0.25)
  // 수관의 요철은 화소가 2m보다 작을 때만 법선에 싣는다. 그 밖에서는 잡음이 된다
  const near = smoothstep(0.8, 2.4, foot).oneMinus()
  m.normalNode = bump(dome.mul(RING_CROWN.height).mul(wood).mul(near).mul(ringDetail), normalView, positionView)
  // 먼 거리의 어두운 골이 새까맣지 않게 하늘빛은 그대로 받는다. 등불 지도는 도시 안쪽만 덮으므로 큰길에 옅은 호박색 띠만 남긴다
  const glow = vec3(1, 0.52, 0.17)
    .mul(street)
    .mul(wood.oneMinus())
    .mul(world.night)
    .mul(0.0009)
    .mul(smoothstep(2000, 12000, positionWorld.sub(cameraPosition).length()).oneMinus().max(0.25))
  m.emissiveNode = glow
  return m
}
