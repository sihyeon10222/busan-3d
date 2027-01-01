import { CustomBlending, DoubleSide, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { hash3 } from '../../../shared/tsl/math'
import {
  attribute,
  cameraPosition,
  dot,
  float,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  reflect,
  smoothstep,
  uint,
  uvec3,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { sunGlint } from '../../../shared/tsl/surroundings'
import { bakedSun, besideWall, maps as area, world } from '../../../shared/tsl/world'
import type { RoomLight } from './materials'
import type { SceneMirror } from './reflection'

/** 바깥 창의 수직 반사율. 맑은 유리 두 겹의 네 면은 0.15쯤이고, 색이 든 유리는 조금 더 비춘다 */
const FACE = 0.13

const flat = (n: N): N => varying(n).setInterpolation('flat')

/** 유리 한 장의 자리표. pan = (왼쪽에서, 밑에서)의 몫과 폭, 높이(16m가 1). 정점마다 실려 온다(scripts/build_buildings.py) */
export const paneCoords = () => {
  const pan = varying(attribute('pan', 'vec4'))
  const size = flat(attribute('pan', 'vec4').zw.mul(16)).max(0.05)
  return { at: pan.xy, size }
}

/**
 * 유리 한 장이 비추는 것과 그 몫. 장마다 조금씩 다르게 기울고 배가 불러, 이웃한 창에 비친 나무가 서로 어긋난다.
 * 낡은 건물의 창이 한 장의 거울로 보이지 않는 까닭이 이것이다.
 */
export const paneReflection = (ctx: CampusContext, mirror: SceneMirror, key: N) => {
  const { at, size } = paneCoords()
  const n0 = normalWorldGeometry.normalize()
  const along = normalize(vec3(n0.z.negate(), 0, n0.x))
  const h = hash3(uvec3(uint(key.mul(255).add(0.5)), uint(size.x.mul(40)), uint(size.y.mul(40)))).toVar()
  const view = normalize(positionWorld.sub(cameraPosition)).toVar()
  const far = positionWorld.sub(cameraPosition).length().toVar()
  const wave = area.noise.sample(vec2(positionWorld.dot(along), positionWorld.y.mul(0.6)).div(5.3)).xy.sub(0.5)
  // 멀어지면 휨은 화소보다 잘아져 반짝이는 점이 된다. 기울기만 남긴다
  const near = smoothstep(140, 30, far)
  const bend = h.xy
    .sub(0.5)
    .mul(0.014)
    .add(at.sub(0.5).mul(h.z.sub(0.35).mul(0.016)).mul(near))
    .add(wave.mul(0.011).mul(near))
  const n = normalize(n0.add(along.mul(bend.x)).add(vec3(0, bend.y, 0))).toVar()
  const r = reflect(view, n).toVar()
  const cos = dot(n0, view).abs().clamp(0, 1)
  const fresnel = float(FACE).add(float(1 - FACE).mul(cos.oneMinus().pow(5)))
  const scene = mirror(positionWorld, n0, r).toVar()
  const sky = (ctx.skyRadiance(r, float(0.03)) as N).rgb
  // 유리에 맺힌 해. 늦은 오후에 창 하나가 번쩍이는 것이다
  const disc = smoothstep(0.9994, 0.99995, r.dot(world.sunDir))
    .mul(bakedSun(besideWall))
    .mul(scene.a.oneMinus())
    .mul(world.night.oneMinus())
    .mul(smoothstep(420, 160, far))
  const glare = vec3(world.sunLight).mul(260).min(vec3(26).div(world.exposure)).mul(disc)
  // 먼 창은 한 화소에 여럿이 들어와 해의 둥근 상이 사라진다. 넓게 번쩍이는 셈으로 잇는다
  const spark = sunGlint(positionWorld, n0, view, key)
    .mul(smoothstep(160, 420, far))
    .div(fresnel)
  return { light: mix(sky, scene.rgb, scene.a).add(glare).add(spark), fresnel, at, size, far, view, n0, along }
}

/** 유리 가장자리의 먼지와 물 자국: 밑변과 귀퉁이에 쌓이고, 겨우 보일 만큼만 흐리다 */
export const paneDust = (at: N, size: N, far: N): N => {
  const edge = at.min(at.oneMinus()).mul(size)
  const grime = area.noise.sample(positionWorld.xy.add(positionWorld.zz.mul(vec2(0.7, 0))).div(2.1)).x
  const low = smoothstep(0.35, 0, at.y.mul(size.y).add(grime.mul(0.12)))
  return smoothstep(0.05, 0, edge.x.min(edge.y))
    .mul(0.5)
    .add(low.mul(0.3))
    .add(grime.mul(0.12))
    .mul(smoothstep(120, 20, far))
    .mul(0.22)
}

/**
 * 바깥 건물의 유리. 비친 것은 프레넬 반사율만큼 그대로 더하고, 뒤의 것은 투과율만큼 남긴다(미리 곱한 알파).
 * 방 안에서 내다볼 때는 맞은편이 아니라 방이 비쳐야 하므로, 등이 켜진 밤에만 옅게 되비춘다.
 */
export const createFacadeGlass = (ctx: CampusContext, mirror: SceneMirror, room: RoomLight) => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-facade-glass'
  m.transparent = true
  m.depthWrite = false
  m.side = DoubleSide
  m.blending = CustomBlending
  m.blendSrc = OneFactor
  m.blendDst = OneMinusSrcAlphaFactor
  const col = varying(attribute('col', 'vec4'))
  const tint = col.rgb.mul(col.rgb)
  const p = paneReflection(ctx, mirror, flat(attribute('col', 'vec4').a))
  const outside = dot(p.n0, p.view).lessThan(0).toFloat()
  const within = vec3(1, 0.95, 0.88).mul(room.level).mul(0.012)
  const dust = paneDust(p.at, p.size, p.far)
  const glow = (ctx.skyRadiance(p.n0, float(1)) as N).rgb
  const through = p.fresnel
    .oneMinus()
    .mul(dot(tint, vec3(0.3333)).mul(0.5).add(0.5))
    .mul(dust.oneMinus())
  // 색 유리는 되비치는 빛에도 제 색이 조금 밴다
  const cast = mix(vec3(1), tint.div(dot(tint, vec3(0.3333)).max(0.05)), 0.25)
  m.colorNode = vec4(mix(within, p.light.mul(cast), outside).mul(p.fresnel).add(glow.mul(dust).mul(0.45).mul(outside)), 1)
  m.opacityNode = through.oneMinus()
  return m
}
