import { DoubleSide, MeshPhysicalNodeMaterial, type DataArrayTexture } from 'three/webgpu'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  abs,
  attribute,
  cameraPosition,
  cos,
  float,
  floor,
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
import { applyCityLight } from './facade-material'
import { DATA_REACH, type GroundData } from './ground-data'
import { yes } from './surface-common'
import { BANK, CELL, CLIFF, OPEN } from './turf-ground'

/** 잎이 줄어들기 시작해 사라지는 거리(m), 키의 배율, 잎의 너비(m)와 멀리서 지키는 가장 작은 너비(화소) */
export interface TurfRing {
  from: number
  to: number
  tall: number
  wide: number
  px: number
}

/** reach = 거리의 배율, pixel = 화소 하나가 1m 앞에서 덮는 너비, now·before = 바람의 시계(지금, 한 프레임 전) */
export const turf = { reach: uniform(1), pixel: uniform(0.0018), now: uniform(0), before: uniform(0) }

const at4 = (v: N, x: number) => abs(v.sub(x)).lessThan(0.5)
/** 네 방향으로 돌려 놓아 같은 조각이 되풀이되는 것이 보이지 않게 한다 */
const quarter = (p: N, k: N): N =>
  select(k.lessThan(0.5), p, select(k.lessThan(1.5), vec2(p.y, p.x.oneMinus()), select(k.lessThan(2.5), p.oneMinus(), vec2(p.y.oneMinus(), p.x))))

/** 칸 안의 자리(0~1)에서 땅의 높이, 기울기, 분류, 구운 색을 읽는다. 정점 셰이더에서만 쓴다 */
export const readTurf = (colors: DataArrayTexture, data: GroundData, spot: N) => {
  const cell = attribute('iCell', 'vec4')
  const h = attribute('iCorner', 'vec4')
  const g = quarter(spot, cell.z).toVar()
  const root = cell.xy.add(g.mul(CELL)).toVar()
  const cut = attribute('iCut', 'vec4')
  const past = yes(g.mul(CELL).dot(cut.xy).add(cut.z).greaterThan(0.02))
  const north = mix(h.x, h.y, g.x)
  const south = mix(h.z, h.w, g.x)
  const ground = mix(north, south, g.y).toVar()
  // 동쪽과 남쪽으로 오르는 정도(m/m)
  const lean = vec2(mix(h.y.sub(h.x), h.w.sub(h.z), g.y), south.sub(north))
    .div(CELL)
    .toVar()
  const tile = floor(cell.xy.add(9001).div(1000)).mul(1000).sub(9000)
  const q = root.sub(tile).div(1000).toVar()
  const soft = texture(data.texture, q).depth(cell.w).level(0).toVar()
  const packed = texture(data.texture, floor(q.mul(data.size)).add(0.5).div(data.size))
    .depth(cell.w)
    .level(0)
    .r.mul(255)
    .round()
  const road = soft.g
    .sub(128 / 255)
    .mul((255 / 127) * DATA_REACH)
    .toVar()
  const cls = packed.mod(32).toVar()
  const steep = lean.length().toVar()
  const bare = texture(colors, q).depth(cell.w).level(1)
  const wall = soft.b.mul(DATA_REACH)
  return { root, ground, lean, steep, cls, road, wall, natural: soft.a, past, bare: bare.rgb, sand: saturate(float(1).sub(abs(bare.a.sub(0.894)).div(0.03))) }
}

/** 화소보다 가늘어진 잎을 넓혀 사라지지 않게 하고, 카메라 쪽으로 돌려세운다 */
export const facing = (dir: N, eye: N, d: N) =>
  mix(vec2(dir.y.negate(), dir.x), vec2(eye.z, eye.x.negate()).div(max(eye.xz.length(), 0.01)), smoothstep(1.5, 6, d).mul(0.8))

export const swayAt = (clock: N, root: N, h: N): N =>
  sin(clock.mul(1.7).add(root.x.mul(0.5)).add(root.y.mul(0.4)))
    .mul(0.6)
    .add(sin(clock.mul(4.3).add(root.x.mul(2.1))).mul(0.4))
    .mul(h)
    .mul(0.09)

/** 잎이 보는 쪽의 법선. 해를 등진 잎은 뒤집어 빛을 받게 하고 대신 어둡게 해(back), 햇빛이 비쳐 드는 것을 흉내 낸다 */
export const leafNormal = (dir: N, lean: N, up = 0.62) => {
  const out = dir.mul(0.95)
  const back = select(out.dot(world.sunDir.xz).lessThan(0), float(1), float(0)).toVar()
  const look = out.mul(back.mul(-2).add(1))
  return { back, normal: varying(vec3(look.x.sub(lean.x), up, look.y.sub(lean.y)).normalize()).setInterpolation('flat') }
}

/**
 * 도시의 풀잎. 잎 하나가 삼각형 한두 개이고 투명한 그림을 쓰지 않는다. 어디에 얼마나 나는지는 지면 재질이 읽는 그림(색, 분류·거리)을
 * 정점 셰이더가 그대로 읽어 정하므로 바닥의 경계와 어긋나지 않는다.
 */
export const createTurfMaterial = (colors: DataArrayTexture, data: GroundData, ring: TurfRing) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'turf'
  const own = attribute('shape', 'vec4')
  const t = positionGeometry.y
  const f = readTurf(colors, data, positionGeometry.xz)
  const { root, ground, lean, steep, cls } = f
  const [r1, r2, r3] = [own.y, own.z, own.w]
  const noiseA = maps.noise
    .sample(root.mul(0.33 / 4))
    .level(0)
    .toVar()
  const noiseB = maps.noise
    .sample(root.mul(0.42 / 4))
    .level(0)
    .toVar()
  // 마른 자리는 지면 재질의 얼룩(ground-near-material.ts의 patch)과 같은 식이다
  const patch = noiseB.x.mul(0.55).add(noiseA.y.mul(0.45)).toVar()
  const clump = maps.noise
    .sample(root.mul(1.1 / 4))
    .level(0)
    .toVar()

  const inside = f.natural.sub(0.5).mul(3).toVar()
  const shrub = yes(at4(cls, 6)).toVar()
  const soil = yes(at4(cls, 8)).toVar()
  const wood = yes(at4(cls, 5)).toVar()
  const bare = yes(at4(cls, 17).or(cls.lessThan(4.5))).toVar()
  const bank = smoothstep(BANK, BANK + 0.08, steep)
    .mul(inside.lessThan(0).toFloat())
    .mul(smoothstep(OPEN.wall, OPEN.wall + 0.5, f.wall))
    .mul(smoothstep(OPEN.road, OPEN.road + 0.5, f.road))
    .toVar()
  // 돌보지 않는 자리(관목, 숲 바닥, 비탈)의 풀은 길고 성기다
  const wild = saturate(
    shrub
      .mul(0.8)
      .add(wood)
      .add(soil.mul(0.6))
      .add(bank)
      .add(smoothstep(0.14, 0.32, steep).mul(0.8)),
  ).toVar()
  const amount = mix(float(1), smoothstep(0.42, 0.62, clump.y.mul(0.5).add(patch.mul(0.5))), saturate(soil.mul(0.95).add(wood.mul(0.75))))
    .mul(mix(float(1), float(0.55), smoothstep(0.56, 0.74, patch)))
    .toVar()
  const room = max(smoothstep(0.12, 0.42, inside).mul(bare.oneMinus()), bank)
    .mul(smoothstep(0.16, 0.34, f.road))
    .mul(f.sand.oneMinus())
    .mul(smoothstep(CLIFF - 0.3, CLIFF, steep).oneMinus())
    .mul(f.past)

  const eye = cameraPosition.sub(vec3(root.x, ground, root.y)).toVar()
  const d = eye.length().toVar()
  const gone = smoothstep(ring.from, ring.to, d.div(turf.reach))
  // 잎마다 정해진 문턱에서 키가 줄어 사라진다
  const alive = saturate(r2.sub(gone).mul(5)).mul(yes(r3.lessThan(room.mul(amount))))
  // 예초기가 닿지 않은 가장자리와 군데군데의 길게 자란 포기
  const tussock = smoothstep(0.56, 0.7, clump.x)
    .mul(mix(float(0.35), float(1), wild))
    .toVar()
  const fringe = smoothstep(1, 0.3, min2(inside, f.road))
    .mul(smoothstep(0.45, 0.6, clump.z))
    .toVar()
  const h = mix(mix(float(0.03), float(0.075), r1), mix(float(0.07), float(0.24), r1.mul(r1)), wild)
    .mul(clump.w.mul(0.7).add(0.65))
    .mul(tussock.mul(1.1).add(1))
    .mul(fringe.mul(0.8).add(1))
    .min(0.34)
    .mul(ring.tall)
    .mul(alive)
    .toVar()
  const a = r1
    .mul(Math.PI * 2)
    .add(root.x.mul(1.7))
    .add(root.y.mul(2.3))
  const dir = vec2(cos(a), sin(a)).toVar()
  const w = max(float(ring.wide).mul(r2.mul(0.6).add(0.7)).mul(wild.mul(0.5).add(1)), d.mul(turf.pixel).mul(ring.px))
    .mul(t.mul(0.6).oneMinus())
    .mul(saturate(h.mul(60)))
  const side = facing(dir, eye, d)
  const bend = h.mul(r2.mul(0.6).add(0.12))
  const place = (clock: N): N => {
    const out = dir
      .mul(bend.mul(t).mul(t))
      .add(side.mul(own.x.sub(0.5)).mul(w))
      .add(
        vec2(0.85, 0.5)
          .mul(swayAt(clock, root, h))
          .mul(t)
          .mul(t),
      )
    return vec3(root.x.add(out.x), ground.sub(0.01).add(h.mul(t.sub(t.mul(t).mul(0.16)))), root.y.add(out.y))
  }
  m.positionNode = movedPosition(place(turf.now), place(turf.before))

  const { back, normal } = leafNormal(dir, lean)
  // 색은 그 자리에 구운 땅의 색에서 갈라 낸다. 풀이 끝나는 거리에서 바닥과 같은 색이라 둥근 경계가 보이지 않는다.
  // 포장과 가까운 자리는 구운 색에 포장이 섞여 있어 잔디의 색으로 옮긴다
  const clean = smoothstep(0.2, 1.3, inside)
  const field = mix(vec3(0.1, 0.122, 0.046), f.bare, clean).toVar()
  const kind = r2.mul(7.13).add(r3.mul(3.7)).fract()
  const straw = smoothstep(0.46, 0.72, patch).mul(0.36).add(0.06).add(wild.mul(0.1))
  const hue = select(kind.lessThan(straw), vec3(1.9, 1.5, 1.45), select(kind.lessThan(straw.add(0.34)), vec3(1.02, 1.3, 0.78), vec3(0.72, 1.06, 0.6)))
  const flat = varying(field.mul(hue).mul(r1.mul(0.7).add(0.85)).mul(back.mul(-0.36).add(1)).mul(clump.z.mul(0.5).add(0.78))).setInterpolation('flat')
  // 밑동은 이웃한 잎에 가려 어둡다. 멀어지면 잎 하나가 여럿을 대신하므로 덜 어둡게 한다
  const deep = varying(mix(mix(float(0.3), float(0.7), smoothstep(5, 26, d)), float(1.45), t))
  const c = flat.mul(deep).toVar('turfColor')
  m.colorNode = c
  m.roughnessNode = float(0.85)
  m.specularIntensityNode = float(0)
  m.normalNode = transformNormalToView(normal)
  applyCityLight(m, c)
  return m
}

const min2 = (a: N, b: N): N => a.min(b)
