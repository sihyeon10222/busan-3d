import { MeshPhysicalNodeMaterial, type DataArrayTexture } from 'three/webgpu'
import { TownShadeNode } from '../../../shared/tsl/town-shade'
import { hash3, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  abs,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  normalWorld,
  positionGeometry,
  positionLocal,
  positionWorld,
  saturate,
  select,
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
import { maps } from '../../../shared/tsl/world'
import { applyCityLight } from './facade-material'
import { DATA_REACH, type GroundData } from './ground-data'
import { property } from './nodes'
import { turfed } from './slope-turf'
import { WET_SAND_ROUGH, bedrock, near, noise, toned, yes } from './surface-common'
import { SURF, line, scattered, surface, surfaceMix, surfaceSwitch, tiltedNormal } from './surface-detail'
import { SPAN } from './tile-geometry'

/** span(m)마다 놓인 줄까지의 거리(m). */
const toJoint = (v: N, span: number): N => abs(fract(v.div(span).add(0.5)).sub(0.5)).mul(span)
/** 지표 분류 번호(data/processed/surface_classes.json) */
const CLS = { shrub: 6, lawn: 7, soil: 8, road: 9, alley: 10, sidewalk: 11, plaza: 12, parking: 13, yard: 14, port: 15, rail: 16, sports: 17, breakwater: 18 }
/** 부지의 갈래(scripts/web/bake_ground.py의 LOT_*) */
const LOT = { asphalt: 0, concrete: 1, block: 2 }
/** 항만의 판 이음: 굽기와 같은 방향(0.52rad)과 크기(26 x 9m) */
const QUAY = { cos: Math.cos(0.52), sin: Math.sin(0.52), long: 26, short: 9 }

/** 경계에서 이만큼(m) 물러난 자리의 색과 분류를 읽는다. 구운 그림의 번짐(1m 화소의 이웃 보간)보다 넓어야 한다 */
const EDGE = 1.6
/** 경계석의 폭(m) */
const KERB = 0.14

/** 풀밭의 바탕 무늬: 밝기 폭의 지수와 요철의 배율. under = 풀잎을 세운 자리의 바닥을 어둡게 하는 몫(잎 사이로 보이는 흙과 그늘), span = 풀잎이 닿는 거리의 배율 */
export const turfLook = { contrast: uniform(1.5), relief: uniform(0.3), under: uniform(0), span: uniform(1) }

type Layer = { userData: { layer: number } }

/**
 * 가까운 지면. 바탕색은 타일마다 구운 그림(1m 화소)이고, 분류·거리 그림(ground-data.ts)이 있는 타일에서는 분류마다 무늬와 요철을 더한다:
 * 부지의 낡은 아스팔트·갈라진 콘크리트·보도블록, 광장의 판석, 항만의 판 이음, 잔디와 흙, 건물 밑동과 길가의 콘크리트 띠.
 * 무늬는 평균이 1인 배율이라 먼 단계의 그림(같은 그림을 줄인 것)과 평균색이 같다.
 */
export const createNearGroundMaterial = (colors: DataArrayTexture, data: GroundData) => {
  const m = new MeshPhysicalNodeMaterial()
  m.envNode = new TownShadeNode('road') as never
  m.name = 'ground'
  const layer = uniform(0).onObjectUpdate(({ object }: { object: Layer }) => object.userData.layer)
  const has = uniform(0).onObjectUpdate(({ object }: { object: Layer }) => data.has(object.userData.layer))
  const q = varying(vec2(positionGeometry.x.mul(SPAN).sub(150), positionGeometry.z.mul(SPAN).sub(1160).add(1000)).div(1000))
  const rough = property('float', 'groundRough')
  const spec = property('float', 'groundSpec')
  const slope = property('vec2', 'groundSlope')
  const N_ = data.size

  const color = Fn(() => {
    const P = positionWorld
    const p = P.xz
    const lm = positionLocal.xz.mul(SPAN).toVar()
    const gx = dFdx(lm).toVar()
    const gy = dFdy(lm).toVar()
    const px = max(gx.length(), gy.length()).toVar()
    const fine = smoothstep(0.012, 0.12, gx.length().mul(gy.length()).sqrt()).oneMinus().toVar()
    const n1 = noise('y', p, 0.33).toVar()
    const n2 = noise('z', p, 2.4).toVar()
    const k = near(100, 900)
    const on = has.mul(surfaceSwitch.pattern).toVar()
    const d = texture(data.texture, q).depth(layer).level(0).toVar()
    // 풀과 포장의 경계. 맨땅의 몫(turf-mask.ts)이 0.5를 지나는 선까지의 거리(m, 안쪽이 +)를 기울기로 어림한다
    const beside = (x: number, y: number) =>
      texture(data.texture, q.add(vec2(x, y).div(N_)))
        .depth(layer)
        .level(0).a
    const rise = vec2(beside(1, 0).sub(beside(-1, 0)), beside(0, 1).sub(beside(0, -1)))
      .mul(0.5)
      .toVar()
    const steepness = rise.length().toVar()
    const edged = smoothstep(0.03, 0.07, steepness).mul(on).toVar()
    const inland = d.a
      .sub(0.5)
      .div(steepness.max(0.03))
      .mul(1000 / N_)
      .toVar()
    // 구운 색과 분류는 1m 화소라 경계에서 두 바닥이 섞인다. 섞인 자리는 제 쪽으로 물러난 자리의 값을 읽어 선을 세운다
    const side = select(inland.greaterThan(0), float(1), float(-1))
    const clean = q
      .add(
        rise
          .div(steepness.max(1e-4))
          .mul(side)
          .mul(max(float(EDGE).sub(abs(inland)), 0))
          .mul(edged)
          .div(1000),
      )
      .toVar()
    const t = texture(colors, clean).depth(layer).grad(dFdx(q), dFdy(q)).toVar()
    const kind = t.a
    const sand = saturate(float(1).sub(abs(kind.sub(0.894)).div(0.06))).toVar()
    const natural = mix(stepBl(kind, 0.93, 0.99), yes(inland.greaterThan(0)), yes(abs(inland).lessThan(EDGE)).mul(edged).mul(sand.oneMinus())).toVar()
    // 분류는 화소 가운데에서 읽는다(섞이면 다른 번호가 된다). 읽는 자리를 1m쯤 흔들어 계단진 경계를 흩는다
    const wobble = maps.noise
      .sample(p.mul(0.37 / 4))
      .xy.sub(0.5)
      .mul(1.3)
    const cell = floor(clean.mul(N_).add(wobble.mul(N_ / 1024)))
      .add(0.5)
      .div(N_)
    const packed = texture(data.texture, cell).depth(layer).level(0).r.mul(255).round()
    const cls = packed.mod(32).toVar()
    const lot = floor(packed.div(32)).toVar()
    // 포장 가장자리(밖이 +)와 건물 외곽까지의 거리(m)
    const toRoad = d.g
      .sub(128 / 255)
      .mul((255 / 127) * DATA_REACH)
      .toVar()
    const toWall = d.b.mul(DATA_REACH).toVar()
    const is = (v: number) => abs(cls.sub(v)).lessThan(0.5)

    // 옛 방식의 잔무늬: 그림이 없는 타일과 꺼 둔 기기에서 쓴다
    const a = maps.detailA.sample(p.div(11))
    const paved = mix(a.r, maps.detailA.sample(p.div(6)).g, 0.5).mul(2)
    const plain = mix(mix(paved, a.b.mul(2), natural), maps.detailA.sample(p.div(9)).a.mul(2), sand)

    const pattern = float(1).toVar()
    // 풀의 색 얼룩: 마른 자리와 무성한 자리
    const stain = vec3(1).toVar()
    // 콘크리트 띠가 덮는 비율과, 틈과 벽 밑 그늘의 배율
    const strip = float(0).toVar()
    const shadeBy = float(1).toVar()
    rough.assign(float(0.9).sub(natural.oneMinus().mul(0.06)))
    spec.assign(0.6)
    slope.assign(vec2(0))
    If(on.greaterThan(0.5), () => {
      const block = is(CLS.sidewalk)
        .or(is(CLS.plaza))
        .or(is(CLS.yard).and(lot.greaterThan(LOT.block - 0.5)))
      const hard = is(CLS.port)
        .or(is(CLS.breakwater))
        .or(is(CLS.yard).and(abs(lot.sub(LOT.concrete)).lessThan(0.5)))
      If(sand.greaterThan(0.5), () => {
        pattern.assign(plain)
      })
        .ElseIf(is(CLS.shrub).or(is(CLS.lawn)), () => {
          // 가파른 비탈은 옆에서 본 좌표로 읽는다. 수평 좌표로만 읽으면 무늬가 세로로 늘어진다
          const n = normalWorld
          const wall = n.y.add(n2.sub(0.5).mul(0.08)).lessThan(0.8)
          const flank = vec2(select(abs(n.x).greaterThan(abs(n.z)), lm.y, lm.x), P.y)
          const at = select(wall, flank, lm).toVar()
          const s = surface(at, SURF.grass, gx, gy)
          const wide = surface(vec2(at.y, at.x.negate()).mul(0.29), SURF.grass, gx.mul(0.29), gy.mul(0.29))
          const tuft = noise('z', p, 5.2)
          const patch = noise('x', p, 0.42).mul(0.55).add(n1.mul(0.45)).toVar()
          pattern.assign(
            s.shade
              .pow(turfLook.contrast)
              .mul(mix(float(1), wide.shade, 0.6))
              .mul(tuft.mul(0.7).add(0.65))
              .mul(n2.mul(0.5).add(0.75)),
          )
          stain.assign(mix(mix(vec3(0.72, 0.9, 0.66), vec3(1), stepBl(patch, 0.32, 0.5)), vec3(1.34, 1.12, 0.98), stepBl(patch, 0.54, 0.7)))
          slope.assign(s.slope.mul(turfLook.relief).add(wide.slope.mul(0.1)).mul(fine))
          const covered = smoothstep(6, 40, P.sub(cameraPosition).length().div(turfLook.span)).oneMinus().mul(turfLook.under)
          stain.mulAssign(mix(vec3(1), vec3(0.72, 0.72, 0.7), covered))
          rough.assign(0.94)
        })
        .ElseIf(cls.lessThan(8.5).or(is(CLS.sports)).or(is(CLS.rail)), () => {
          // 흙, 숲 바닥, 운동장, 철도 자갈
          const s = surface(lm, SURF.dirt, gx, gy)
          pattern.assign(s.shade)
          slope.assign(s.slope.mul(mix(float(0.7), float(1.6), yes(is(CLS.rail)))).mul(fine))
          rough.assign(0.94)
        })
        .ElseIf(block, () => {
          // 보도블록(0.2 x 0.1 엇갈림)과 광장의 판석(0.6 x 0.4)
          const slab = yes(is(CLS.plaza))
          const bw = mix(float(0.2), float(0.6), slab)
          const bh = mix(float(0.1), float(0.4), slab)
          const row = floor(lm.y.div(bh)).toVar()
          const u = lm.x.div(bw).add(row.mod(2).mul(0.5)).toVar()
          const col = floor(u).toVar()
          const bx = u.sub(col).mul(bw)
          const by = lm.y.div(bh).sub(row).mul(bh)
          const e = min(min(bx, bw.sub(bx)), min(by, bh.sub(by)))
          const r = hash3(uvec3(uint(col.add(65536)), uint(row.add(65536)), uint(3)))
          const far = smoothstep(bw.mul(0.16), bw.mul(0.7), gx.length().mul(gy.length()).sqrt()).toVar()
          const s = surface(lm, SURF.concrete, gx, gy)
          pattern.assign(
            mix(r.x.mul(0.36).add(0.84), float(1.02), far)
              .mul(s.shade.mul(0.6).add(0.4))
              .mul(
                line(e, mix(float(0.008), float(0.012), slab), px)
                  .mul(far.oneMinus())
                  .mul(0.7)
                  .oneMinus(),
              ),
          )
          slope.assign(r.xz.sub(0.5).mul(0.09).mul(far.oneMinus()).add(s.slope.mul(0.5)).mul(fine).mul(surfaceSwitch.relief))
          rough.assign(0.86)
          spec.assign(0.5)
        })
        .ElseIf(hard, () => {
          // 콘크리트 바닥. 항만은 굽기와 같은 방향의 큰 판, 부지는 3m 타설 칸
          const port = yes(is(CLS.port))
          const X = P.x
          const Y = P.z.negate()
          const ju = toJoint(X.mul(QUAY.cos).sub(Y.mul(QUAY.sin)), QUAY.long)
          const jv = toJoint(X.mul(QUAY.sin).add(Y.mul(QUAY.cos)), QUAY.short)
          const joint = mix(line(min(toJoint(lm.x, 3), toJoint(lm.y, 3)), 0.02, px), line(min(ju, jv), 0.05, px), port)
          // 타설 칸(3m)마다 그림을 밀어 읽는다. 그림의 큰 금이 칸을 넘어 이어지면 되풀이가 드러난다
          const slabAt = hash3(uvec3(uint(floor(lm.x.div(3).add(0.5)).add(4096)), uint(floor(lm.y.div(3).add(0.5)).add(4096)), uint(17)))
          const s = surface(lm.add(slabAt.xy.mul(2.23)), SURF.cracked, gx, gy)
          pattern.assign(s.shade.mul(joint.mul(0.55).oneMinus()))
          slope.assign(s.slope.mul(0.7).mul(fine))
          spec.assign(0.5)
        })
        .Else(() => {
          // 아스팔트: 부지, 주차장, 길 면이 덮지 않은 차도 분류. 금은 군데군데만 가고, 덧씌운 자리와 기름 얼룩과 포장의 이음이 넓은 바닥을 가른다
          const wide = noise('x', p, 0.09)
          const cracked = yes(noise('x', p, 0.05).mul(0.55).add(n1.mul(0.43)).add(n2.mul(0.02)).greaterThan(0.54))
          const s = surfaceMix(scattered(lm, wide, n2), SURF.asphalt, SURF.asphaltOld, cracked, gx, gy)
          const cell = floor(vec2(lm.x.div(6.5), lm.y.div(4.2)))
          const r = hash3(uvec3(uint(cell.x.add(4096)), uint(cell.y.add(4096)), uint(41)))
          const f = fract(vec2(lm.x.div(6.5), lm.y.div(4.2)))
          const from = r.yz.mul(0.4)
          const inside = min(
            min(f.x.sub(from.x), from.x.add(0.28).add(r.z.mul(0.3)).sub(f.x)).mul(6.5),
            min(f.y.sub(from.y), from.y.add(0.3).add(r.y.mul(0.28)).sub(f.y)).mul(4.2),
          )
          const held = yes(r.x.lessThan(0.3))
          const patch = saturate(inside.div(px).add(0.5)).mul(held)
          const seal = line(abs(inside), 0.03, px).mul(held)
          const seam = line(toJoint(lm.x.add(lm.y.mul(0.06)), 3.6), 0.022, px).mul(smoothstep(0.35, 0.6, n1))
          const oil = stepBl(n1.mul(0.45).add(n2.mul(0.35)).add(wide.mul(0.2)), 0.58, 0.7)
          pattern.assign(
            s.shade
              .pow(1.2)
              .mul(mix(float(1), mix(float(0.74), float(1.18), yes(r.y.greaterThan(0.7))), patch))
              .mul(seal.mul(0.5).oneMinus())
              .mul(seam.mul(0.35).oneMinus())
              .mul(oil.mul(0.3).oneMinus())
              .mul(wide.mul(0.5).add(0.75)),
          )
          // 담장 밑과 길가에는 흙먼지가 쌓여 누렇다
          const dust = smoothstep(1.5, 0.1, min(toWall, max(toRoad, 0))).mul(smoothstep(0.35, 0.65, n1.mul(0.6).add(n2.mul(0.4))))
          stain.assign(mix(vec3(1), vec3(1.5, 1.32, 1.08), dust.mul(0.75)))
          slope.assign(s.slope.mul(fine).mul(patch.mul(0.4).oneMinus()))
          rough.assign(0.93)
          spec.assign(0.42)
        })
      // 건물 밑동: 벽에 닿는 자리의 그늘, 그리고 건물을 따라 두른 콘크리트 띠(폭은 건물마다 다르고 없는 건물도 있다)
      const built = natural.oneMinus().mul(sand.oneMinus())
      const apron = noise('x', p, 0.07)
      const width = apron.mul(0.9).sub(0.12)
      // 띠가 화소보다 가늘어지면 덮는 비율만큼 옅어진다. 이 곱이 없으면 멀리서 건물 둘레 몇 m가 통째로 반쯤 콘크리트색이 되어 건물 사이가 밝아진다
      const band = saturate(width.sub(toWall).div(px).add(0.5))
        .mul(saturate(width.div(px)))
        .mul(built)
        .mul(yes(width.greaterThan(0.2)))
      const seam = line(abs(toWall.sub(width)), 0.025, px)
        .mul(built)
        .mul(yes(width.greaterThan(0.2)))
      // 길가: 길 면 바깥 0.2~0.7m의 콘크리트 턱과 길에 닿는 자리의 어두운 틈
      // 턱의 폭은 한 길에서 고르다. 몇 m마다 폭이 흔들리면 물결처럼 보인다
      const lawn = yes(is(CLS.shrub).or(is(CLS.lawn)))
      const curbW = mix(noise('y', p, 0.012).mul(0.5).add(0.05), float(KERB), lawn)
      const curb = saturate(curbW.sub(toRoad).div(px).add(0.5))
        .mul(saturate(curbW.div(px)))
        .mul(yes(toRoad.greaterThan(0)))
        .mul(max(built, lawn))
      // 풀과 포장이 만나는 선의 경계석. 풀 쪽 가장자리에 놓는다
      const kerb = saturate(float(KERB).sub(inland).div(px).add(0.5))
        .mul(saturate(float(KERB).div(px)))
        .mul(yes(inland.greaterThan(0)))
        .mul(lawn)
        .mul(edged)
      const gap = line(toRoad, 0.06, px).mul(built)
      // 경계석 바로 안쪽은 발에 밟혀 흙이 드러나고 어둡다
      const inner = min(inland, mix(float(9), toRoad, yes(toRoad.greaterThan(0)))).sub(KERB)
      const bare = smoothstep(0.02, 0.42, inner.add(n2.sub(0.5).mul(0.5)))
        .oneMinus()
        .mul(lawn)
        .mul(smoothstep(0.5, 0.12, px))
      stain.assign(mix(stain, vec3(0.8, 0.62, 0.62), bare.mul(0.75)))
      strip.assign(max(max(band, curb), kerb))
      shadeBy.assign(
        seam
          .mul(0.4)
          .oneMinus()
          .mul(gap.mul(0.5).oneMinus())
          .mul(mix(float(0.62), float(1), smoothstep(0, 0.22, toWall))),
      )
      slope.mulAssign(strip.oneMinus())
    }).Else(() => {
      pattern.assign(mix(float(1), plain, k.mul(0.6)).mul(mix(float(1), n2.mul(0.5).add(0.75), k.mul(natural))))
    })
    // 띠는 바탕색을 덮는다. 구운 그림의 색(1m 화소)을 곱하면 띠의 가장자리가 흐려진다
    const concrete = vec3(0.2, 0.196, 0.184).mul(n2.mul(0.3).add(0.85)).mul(n1.mul(0.36).add(0.82))
    const c0 = mix(toned(t.rgb, sand).mul(pattern).mul(stain), concrete, strip).mul(shadeBy)
    const steep = stepBl(normalWorld.y.add(n1.sub(0.5).mul(0.16)), 0.84, 0.66).mul(natural)
    // 길과 집터 사이의 가파른 둑은 돌을 쌓은 축대로 그린다(0.5 x 0.32m 막돌, 엇갈려 쌓기)
    // 축대의 색은 구운 그림에 없다. 멀어지면 바탕색으로 돌려보내 먼 단계의 그림과 맞춘다
    const bank = stepBl(normalWorld.y, 0.86, 0.72).mul(natural.oneMinus()).mul(sand.oneMinus()).mul(on).mul(near(250, 700))
    const course = floor(P.y.div(0.32))
    const along = P.x.add(P.z).div(0.5).add(course.mod(2).mul(0.5))
    const stone = hash3(uvec3(uint(floor(along).add(65536)), uint(course.add(4096)), uint(5)))
    const mortar = line(
      min(min(fract(along), fract(along).oneMinus()).mul(0.5), min(fract(P.y.div(0.32)), fract(P.y.div(0.32)).oneMinus()).mul(0.32)),
      0.04,
      px,
    )
    const wall = mix(vec3(0.19, 0.176, 0.152), vec3(0.3, 0.285, 0.255), stone.x)
      .mul(n2.mul(0.4).add(0.8))
      .mul(mortar.mul(0.7).oneMinus())
    const c1 = mix(
      mix(turfed(c0, natural.oneMinus().mul(sand.oneMinus()), natural.mul(yes(is(CLS.sports)).oneMinus()), n1, n2), wall, bank),
      bedrock(P, n1, n2),
      steep,
    )
    const wet = sand.mul(stepBl(P.y, 0.55, 0.05))
    rough.assign(mix(rough, float(WET_SAND_ROUGH), wet))
    return mix(c1, vec3(0.03, 0.038, 0.028), stepBl(P.y, -0.4, -2.2))
  })().toVar('groundColor')

  m.colorNode = color
  m.roughnessNode = rough
  m.specularColorNode = vec3(spec)
  m.normalNode = tiltedNormal(normalWorld, slope.mul(smoothstep(0.6, 0.9, normalWorld.y)))
  applyCityLight(m, color)
  return m
}
