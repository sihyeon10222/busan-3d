import { DoubleSide, MeshPhysicalNodeMaterial, type Texture } from 'three/webgpu'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  attribute,
  cameraPosition,
  cos,
  float,
  max,
  mix,
  positionGeometry,
  saturate,
  select,
  sin,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { maps, world } from '../../../shared/tsl/world'
import type { LawnMap } from './blade-map'
import { wind } from './cover-material'
import type { ZoneLight } from './zone-light'

/** 잎이 줄어들기 시작해 사라지는 거리(m), 키의 배율, 잎의 너비(m)와 멀리서 지키는 가장 작은 너비(화소) */
export interface Ring {
  from: number
  to: number
  tall: number
  wide: number
  px: number
}

export const blades = { reach: uniform(1), pixel: uniform(0.0018) }

/** 원본 풀잎의 세 색(pk_kit.py의 GC): 초록, 연두, 마른색. 마른색은 웹의 붉은 저녁 해에서 주황으로 타지 않게 낮췄다 */
const GREEN = vec3(0.056, 0.098, 0.02)
const LIME = vec3(0.1, 0.145, 0.034)
const STRAW = vec3(0.2, 0.182, 0.074)

/** 네 방향으로 돌려 놓아 같은 조각이 되풀이되는 것이 보이지 않게 한다 */
const quarter = (p: N, k: N): N =>
  select(k.lessThan(0.5), p, select(k.lessThan(1.5), vec2(p.y, p.x.oneMinus()), select(k.lessThan(2.5), p.oneMinus(), vec2(p.y.oneMinus(), p.x))))

/**
 * 잔디 풀잎. 잎 하나가 삼각형 한두 개이고 투명한 그림을 쓰지 않는다.
 * 낮은 해를 옆으로 받은 잎이 노랗게 빛나고 등진 잎은 비쳐 어둡게 보이는 것이 저녁 잔디의 모습이라, 잎마다 다른 쪽을 보게 한다.
 */
export const createBladeMaterial = (map: LawnMap, light: ZoneLight, ring: Ring) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'zone-blade-frame'
  const at = attribute('patchAt', 'vec4')
  const own = attribute('shape', 'vec4')
  const t = positionGeometry.y
  const root = at.xy.add(quarter(positionGeometry.xz, at.w).mul(at.z)).toVar()
  const field = vec2(root.x.sub(map.origin[0]), root.y.negate().sub(map.origin[1])).toVar()
  const read = (t: Texture): N => texture(light.own(t), field.div(map.step).div(vec2(...map.size)))
  const soil = read(map.ground).level(0).rg.toVar()
  const ground = soil.x
  const b = read(map.cover).level(0).toVar()
  const edge = b.r.mul(3).sub(1)
  const worn = b.g
  const dry = soil.y
  const slope = b.ba.sub(128 / 255).mul(255 / 127)
  // 1.7m, 0.6m 크기의 얼룩: 무성한 자리와 성긴 자리
  const spot = maps.noise.sample(root.mul(0.42 / 4)).level(0)
  const lush = spot.w.sub(0.5).mul(0.6).add(1.04)
  const eye = cameraPosition.sub(vec3(root.x, ground, root.y))
  const d = eye.length().toVar()
  const gone = smoothstep(ring.from, ring.to, d.div(blades.reach))
  // 잎마다 정해진 문턱에서 키가 줄어 사라진다
  const [r1, r2, r3] = [own.y, own.z, own.w]
  const alive = saturate(r2.sub(gone).mul(5))
    .mul(smoothstep(0.02, 0.05, edge.add(r3.sub(0.5).mul(0.05))))
    .mul(select(r3.lessThan(worn.mul(0.8)), float(0), float(1)))
  // 경계석 옆은 예초기가 닿지 않아 길게 자란 풀이 군데군데 남는다
  const fringe = smoothstep(0.42, 0.1, edge)
    .mul(smoothstep(0.5, 0.62, spot.y))
    .mul(select(r1.fract().greaterThan(0.45), float(1), float(0)))
    .toVar()
  const h = mix(float(0.038), float(0.092), r3).mul(lush).mul(ring.tall).mul(worn.mul(0.62).oneMinus()).mul(fringe.mul(1.9).add(1)).mul(alive).toVar()
  const a = r1
    .mul(Math.PI * 2)
    .add(root.x.mul(1.7))
    .add(root.y.mul(2.3))
  const dir = vec2(cos(a), sin(a)).toVar()
  const facing = vec2(eye.z, eye.x.negate()).div(max(eye.xz.length(), 0.01))
  const side = mix(vec2(dir.y.negate(), dir.x), facing, smoothstep(1.5, 6, d).mul(0.8))
  const w = max(float(ring.wide).mul(r2.mul(0.6).add(0.7)), d.mul(blades.pixel).mul(ring.px))
    .mul(t.mul(0.55).oneMinus())
    .mul(saturate(h.mul(60)))
  const bend = h.mul(r2.mul(0.55).add(0.08))
  const sway = (q: N): N =>
    sin(q.mul(1.7).add(root.x.mul(0.5)).add(root.y.mul(0.4)))
      .mul(0.6)
      .add(sin(q.mul(4.3).add(root.x.mul(2.1))).mul(0.4))
      .mul(h)
      .mul(0.09)
  const place = (q: N): N => {
    const out = dir
      .mul(bend.mul(t).mul(t))
      .add(side.mul(own.x.sub(0.5)).mul(w))
      .add(vec2(0.85, 0.5).mul(sway(q)).mul(t).mul(t))
    return vec3(root.x.add(out.x), ground.add(0.008).add(h.mul(t.sub(t.mul(t).mul(0.16)))), root.y.add(out.y))
  }
  m.positionNode = movedPosition(place(wind.now), place(wind.before))

  // 잎이 보는 쪽. 해를 등진 잎은 뒤집어 빛을 받게 하고 대신 어둡게 해, 햇빛이 비쳐 드는 것을 흉내 낸다
  const lean = vec2(dir.x, dir.y).mul(0.95)
  const back = select(lean.dot(world.sunDir.xz).lessThan(0), float(1), float(0))
  const look = lean.mul(back.mul(-2).add(1))
  const normal = varying(vec3(look.x.sub(slope.x), 0.62, look.y.add(slope.y)).normalize()).setInterpolation('flat')
  const kind = r2.mul(7.13).add(r3.mul(3.7)).fract()
  const straw = dry.mul(0.26).add(0.1).add(fringe.mul(0.4))
  const tint = vec3(dry.mul(0.66).add(0.84), dry.mul(0.07).add(0.97), 0.84)
  const base = select(kind.lessThan(straw), STRAW, select(kind.lessThan(straw.add(0.34)), LIME, GREEN))
  const flat = varying(base.mul(tint).mul(r1.mul(0.9).add(0.72)).mul(back.mul(-0.42).add(1)).mul(spot.z.mul(0.5).add(0.75))).setInterpolation('flat')
  // 밑동은 이웃한 잎에 가려 어둡다. 멀어지면 잎 하나가 여럿을 대신하므로 덜 어둡게 한다
  const deep = varying(mix(mix(float(0.2), float(0.5), smoothstep(6, 40, d)), float(1.5), t))
  const c = flat.mul(deep).toVar('zBladeColor')
  m.colorNode = c
  m.roughnessNode = float(0.85)
  m.specularIntensityNode = float(0)
  m.normalNode = transformNormalToView(normal)
  light.apply(m, c, { normal })
  return m
}
