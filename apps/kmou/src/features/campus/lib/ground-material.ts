import { MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, Vector4 } from 'three/webgpu'
import { normalMap } from 'three/tsl'
import type { CampusContext } from '../../../shared/lib/feature'
import { COVER, COVERS, groundMap } from '../../../shared/tsl/ground-map'
import { stepBl } from '../../../shared/tsl/math'
import { lampGround, nightFill, slickened } from '../../../shared/tsl/lamps'
import {
  Fn,
  If,
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  exp,
  float,
  floor,
  fract,
  fwidth,
  int,
  mat3,
  mix,
  mrt,
  normalWorld,
  positionWorld,
  select,
  sin,
  smoothstep,
  texture,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { AREA_ORIGIN, areaUv, besideWall, maps as area, skyBands } from '../../../shared/tsl/world'
import type { MaterialInfo, SurfaceMaps } from './materials'

/** 무늬에 방향이 없는 땅의 재질. 돌려 겹쳐도 이음매가 보이지 않는다(보도블록은 줄눈이 어긋나 못 한다) */
const LOOSE = ['lawn', 'turf', 'soil', 'forest_floor', 'sand', 'pebble', 'rock', 'asphalt']
const GRASS = ['lawn', 'turf', 'soil']
/** 부두 콘크리트 판의 한 변(m) */
const SLAB = 5
/** 찻길 가장자리의 콘크리트 측구가 끝나는 거리(m) */
const GUTTER = 0.34

/** 중앙로가 동쪽에서 북쪽으로 틀어진 각(라디안). 보도의 블록이 길과 나란하다 */
const WALK_AXIS = 0.515

const turned = (v: N, a: number): N => vec2(v.x.mul(Math.cos(a)).add(v.y.mul(Math.sin(a))), v.y.mul(Math.cos(a)).sub(v.x.mul(Math.sin(a))))

const flat = (n: N): N => varying(n).setInterpolation('flat')

/** 정점에 실린 땅의 값(scripts/build_ground.py) */
const read = (table: MaterialInfo[]) => {
  const mat = flat(attribute('mat', 'uvec4'))
  const more = varying(attribute('uv1', 'vec2'))
  const kind = int(mat.x)
  const is = (...names: string[]): N =>
    names
      .map((name) => kind.equal(int(table.findIndex((t) => t.name === name))))
      .reduce((a, b) => a.or(b))
      .toFloat()
  return {
    mat,
    is,
    /** 재질이 바뀌는 경계까지의 거리(m). 멀면 2 */
    edge: more.x.mul(65535 / (64 * 256)).toVar('edgeAt'),
    /** 갓돌까지의 거리(m). 멀면 4 */
    kerb: more.y.mul(65535 / (32 * 256)).toVar('kerbAt'),
    /** 무늬의 자리(m). 넷째 값이 1이면 세계의 동, 북을 쓴다 */
    uv: select(mat.w.equal(1), vec2(positionWorld.x.add(AREA_ORIGIN.east), float(AREA_ORIGIN.north).sub(positionWorld.z)), attribute('uv', 'vec2')).toVar(
      'groundUv',
    ),
  }
}

/**
 * 땅의 무늬가 되풀이되는 것을 깬다. 13m쯤의 얼룩을 따라, 같은 그림을 그대로 읽거나 37도 돌리고 1.37배로 늘려 읽는다.
 * 두 무늬를 다 읽어 섞지 않고 하나만 고른다. 넘어가는 띠에서는 1cm 알갱이마다 갈라 골라 이음매를 감춘다(풀과 자갈이라 티가 나지 않는다).
 * 섞으려면 화면 가득한 땅에서 그림을 두 번 더 읽어야 한다.
 */
const breakUp = (uv: N) => {
  const [c, s] = [Math.cos(0.645), Math.sin(0.645)]
  const turn = (v: N): N => vec2(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c))).div(1.37)
  const n = area.noise.sample(positionWorld.xz.div(53)).x
  const grain = fract(sin(floor(positionWorld.xz.mul(90)).dot(vec2(12.9898, 78.233))).mul(43758.5453))
  const other = n.add(grain.sub(0.5).mul(0.05)).greaterThan(0.5).toVar('turnedGround')
  // 고른 자리가 화소마다 튀므로 줄인 그림의 단계는 고르기 전의 자리로 정한다. 미분은 갈래 밖에서 한 번만 한다
  const dx = dFdx(uv).toVar()
  const dy = dFdy(uv).toVar()
  /** 무늬의 크기(m)와, 돌려도 되는 재질인지를 받아 읽을 자리와 미분을 준다 */
  return (scale: N, loose: N) => {
    const second = other.and(loose.greaterThan(0.5))
    const pick = (v: N, shift: N = vec2(0)): N => select(second, turn(v).add(shift), v)
    return {
      at: pick(uv.div(scale), vec2(0.37, 0.71)),
      dx: pick(dx.div(scale)),
      dy: pick(dy.div(scale)),
      /** 돌려 읽은 기울기(-1~1)를 땅의 축으로 되돌린다 */
      unturn: (v: N): N => select(second, vec2(v.x.mul(c).add(v.y.mul(s)), v.y.mul(c).sub(v.x.mul(s))), v),
    }
  }
}

/**
 * 땅의 넓은 얼룩. 어느 땅도 100m에 걸쳐 한 색이 아니다: 잔디는 볕과 물에 따라 누렇거나 짙고, 포장은 젖은 자리와 닳은 자리가 갈린다.
 * 서로 맞물리지 않는 세 크기(110m, 31m, 7m)를 겹쳐 하늘에서도 눈높이에서도 바둑판이 보이지 않게 한다.
 * 땅과, 풀이 읽는 내려다본 그림이 같은 식을 쓴다. 다르면 풀이 끝나는 자리에 고리가 보인다.
 */
const weathered = (albedo: N, grass: N): N => {
  const p = positionWorld.xz
  const wide = area.noise.sample(p.div(440)).x
  const middle = area.noise.sample(p.div(124).add(0.31)).y
  const small = area.noise.sample(p.div(56).add(0.67)).z
  const tone = wide.sub(0.5).mul(0.5).add(middle.sub(0.5).mul(0.5)).add(small.sub(0.5).mul(0.35)).toVar()
  // 잔디: 밝은 쪽은 마른 풀빛으로, 어두운 쪽은 짙은 풀빛으로. 포장: 밝기만 바뀌고 어두운 쪽이 조금 누렇다
  const dry = smoothstep(-0.05, 0.4, tone)
  const lawn = mix(vec3(0.82, 0.88, 0.82), vec3(1.42, 1.14, 0.95), dry).mul(tone.mul(0.5).add(1))
  const paved = mix(vec3(0.95, 0.93, 0.89), vec3(1), smoothstep(-0.3, 0.1, tone)).mul(tone.mul(0.55).add(1))
  return albedo.mul(mix(paved, lawn, grass))
}

/** 한 줄눈의 덮은 몫. 멀어져 줄눈이 화소보다 가늘어지면 그 폭만큼만 어두워진다(깜박이지 않는다) */
const groove = (at: N, every: number, width: number): N => {
  const d = fract(at.div(every).add(0.5)).sub(0.5).abs().mul(every)
  const px = fwidth(at).max(1e-4)
  return stepBl(d, px.mul(0.5).add(width / 2), px.mul(-0.5).add(width / 2)).mul(px.div(width).max(1).reciprocal())
}

export const createGroundMaterial = (table: MaterialInfo[], maps: SurfaceMaps, ctx: CampusContext) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'campus-ground'
  const base = uniformArray(table.map((t) => new Vector4(t.color[0], t.color[1], t.color[2], t.rough)))
  const info = uniformArray(table.map((t) => new Vector4(t.metal, t.scale ?? 1, t.layer, LOOSE.includes(t.name) ? 1 : 0)))
  // 갈래마다 셈이 달라 화소 하나의 답을 한 번에 구해 셋으로 묶는다: 색 / 거칠기, 틈의 가림, 되비침 / 기울기
  const all = Fn(() => {
    const col = varying(attribute('col', 'vec4'))
    const g = read(table)
    const grass = g.is(...GRASS).toVar('isGrass')
    const p = positionWorld
    const away = p.sub(cameraPosition).length().toVar('groundAway')

    /** 재질 하나를 읽는다: 색(무늬 포함), 거칠기, 기울기, 틈의 가림 */
    const at = breakUp(g.uv)
    // 콘크리트 판은 줄눈에서 끊기므로 판마다 그림의 다른 자리를 읽는다. 5m마다 같은 얼룩이 되풀이되지 않는다
    const cell = floor(g.uv.div(SLAB).add(0.5))
    const slabKey = fract(sin(cell.dot(vec2(127.1, 311.7))).mul(43758.5453)).toVar('slabKey')
    const shift = vec2(slabKey, slabKey.mul(7.31).fract()).mul(g.is('concrete_slab', 'concrete_ground'))
    const surface = (index: N, tint: N) => {
      const b = base.element(index).toVar()
      const e = info.element(index).toVar()
      const q = at(e.y, e.w)
      const layer = e.z.max(0)
      const at2 = q.at.add(shift)
      const c = texture(maps.color, at2).depth(layer).grad(q.dx, q.dy)
      const d = texture(maps.detail, at2).depth(layer).grad(q.dx, q.dy).toVar()
      return { color: b.rgb.mul(c.rgb.mul(2)).mul(tint), rest: vec4(b.a.mul(d.b.mul(2)), q.unturn(d.rg.mul(2).sub(1)), d.a) }
    }
    const near = area.noise.sample(p.xz.div(9.7)).toVar('groundFine')
    const tint = col.rgb.mul(col.rgb).toVar()
    const first = surface(g.mat.x, tint)
    const color = first.color.toVar('groundColor')
    const rest = first.rest.toVar('groundRest')

    const soft = g.mat.y.greaterThan(0)
    const hard = g.is('paver', 'concrete_ground', 'concrete_slab')
    // 경계를 섞는다. 높은 알갱이(무늬의 밝은 쪽)가 먼저 비집고 나와, 자로 그은 줄 대신 흙과 자갈이 엉킨 자리가 된다
    If(soft.and(g.edge.lessThan(0.8)), () => {
      const other = surface(g.mat.y, vec3(1))
      const over = other.color.toVar()
      const wave = area.noise.sample(p.xz.div(3.1)).x.sub(0.5).mul(1.5).add(near.y.sub(0.5).mul(1.1)).toVar()
      const lift = over.y.sub(color.y).mul(1.5).clamp(-0.2, 0.2)
      // 두 땅이 서로의 짝이면 경계선에서 절반씩이다. 양쪽에서 부호를 뒤집어 읽어야 이어진다
      const sign = select(g.mat.x.lessThan(g.mat.y), float(1), float(-1))
      const both = wave.mul(sign).mul(0.55).sub(g.edge).add(lift)
      const creep = wave.mul(0.34).add(0.03).sub(g.edge).add(lift.mul(0.3))
      const w = smoothstep(-0.07, 0.07, mix(both, creep, hard)).toVar()
      color.assign(mix(color, over, w))
      rest.assign(mix(rest, other.rest, w))
    })

    const albedo = weathered(color, grass).toVar('groundAlbedo')
    const rough = rest.x.toVar('groundRough')
    const slope = rest.yz.toVar('groundSlope')

    const road = g.is('asphalt').toVar('isRoad')
    const slab = g.is('concrete_slab', 'concrete_ground').toVar('isSlab')
    const paver = g.is('paver')
    const stone = g.is('curb').toVar('isKerb')
    const patch = area.noise.sample(p.xz.div(17)).toVar('groundPatch')

    If(road.greaterThan(0.5), () => {
      // 오래된 아스팔트는 역청이 닳아 골재가 드러난다: 새 노면보다 밝고 누렇다
      albedo.mulAssign(mix(vec3(1.28, 1.24, 1.16), vec3(1.95, 1.86, 1.68), patch.x.mul(0.6).add(near.z.mul(0.4)).smoothstep(0.25, 0.75)))
      const k = g.kerb
      const lane = stepBl(k, 2.95, 2.4)
      // 바퀴가 지나는 두 줄은 반들거리고, 차로 가운데에는 떨어진 기름이 배어 있다
      const track = exp(k.sub(0.62).div(0.2).pow(2).negate()).add(exp(k.sub(1.95).div(0.24).pow(2).negate()))
      const oil = exp(k.sub(1.27).div(0.17).pow(2).negate())
      const wear = patch.y.mul(0.8).add(0.35)
      albedo.mulAssign(float(1).sub(track.mul(0.17).add(oil.mul(0.12)).mul(wear).mul(lane)))
      rough.subAssign(track.mul(0.2).mul(wear).mul(lane))
      // 콘크리트 측구와 그 안쪽에 쌓인 흙먼지
      const inside = stepBl(k, 3.98, 3.9)
      const px = fwidth(k).max(0.004)
      const gutter = stepBl(k.add(near.x.sub(0.5).mul(0.03)), px.add(GUTTER), float(GUTTER).sub(px))
        .mul(inside)
        .toVar()
      const cement = vec3(0.25, 0.243, 0.226).mul(near.y.mul(0.35).add(0.82)).mul(rest.w.mul(0.3).add(0.7))
      albedo.assign(mix(albedo, cement, gutter))
      rough.assign(mix(rough, float(0.86), gutter))
      const silt = stepBl(k.sub(near.x.mul(0.22)), 0.4, 0).mul(inside)
      albedo.assign(mix(albedo, vec3(0.085, 0.074, 0.056), silt.mul(patch.z.mul(0.7).add(0.15))))
      const seam = stepBl(k.sub(GUTTER).abs(), 0.022, 0.006).mul(inside)
      albedo.mulAssign(seam.mul(0.5).oneMinus())
    })
    If(slab.greaterThan(0.5), () => {
      albedo.mulAssign(slabKey.mul(0.16).add(0.9))
      const joint = groove(g.uv.x, SLAB, 0.022)
        .max(groove(g.uv.y, SLAB, 0.022))
        .toVar()
      // 줄눈 둘레는 물이 고이고 말라 더 짙고, 줄눈에는 이끼와 흙이 찬다
      const by = fract(g.uv.div(SLAB).add(0.5)).sub(0.5).abs().mul(SLAB)
      const damp = stepBl(by.x.min(by.y).add(near.x.mul(0.3)), 0.42, 0).mul(patch.y)
      albedo.mulAssign(damp.mul(0.3).oneMinus())
      albedo.assign(mix(albedo, mix(vec3(0.05, 0.046, 0.038), vec3(0.045, 0.062, 0.022), patch.x.smoothstep(0.45, 0.65)), joint.mul(0.85)))
      // 흘린 기름과 녹물, 바닷물이 마른 자국
      const stain = patch.z.mul(0.6).add(near.y.mul(0.4)).smoothstep(0.56, 0.74)
      albedo.mulAssign(mix(vec3(1), vec3(0.66, 0.62, 0.55), stain.mul(0.75)))
      rough.subAssign(stain.mul(0.14))
    })
    // 중앙로, 로터리, 해사대학관 둘레의 보도는 벽돌이 아니라 네모난 색 블록이다. 색만 셈하고 벽돌 그림의 줄눈과 기울기는 지운다
    If(paver.greaterThan(0.5).and(g.mat.z.greaterThan(0)), () => {
      const rhombus = g.mat.z.equal(2)
      const q = select(
        rhombus,
        turned(g.uv, WALK_AXIS + Math.PI / 4).div(0.42),
        turned(g.uv, WALK_AXIS).div(select(g.mat.z.equal(4), float(0.62), float(0.3))),
      ).toVar('tileAt')
      const id = floor(q)
      const odd = fract(id.x.add(id.y).mul(0.5)).greaterThan(0.25)
      const key = fract(sin(id.dot(vec2(12.9898, 78.233))).mul(43758.5453))
      const cream = vec3(0.37, 0.29, 0.2)
      const red = vec3(0.235, 0.083, 0.058)
      const orange = vec3(0.39, 0.165, 0.075)
      const mixed = select(odd, select(key.lessThan(0.62), orange, red), select(key.lessThan(0.55), cream, select(key.lessThan(0.8), orange, red)))
      const plain = g.mat.z.greaterThan(2.5)
      const granite = g.mat.z.equal(4)
      const ash = select(granite, vec3(0.5, 0.49, 0.46).mul(key.mul(0.14).add(0.93)), vec3(0.3, 0.295, 0.28).mul(key.mul(0.42).add(0.76)))
      const px = fwidth(q.x).add(fwidth(q.y)).toVar()
      // 블록이 화소보다 작아지면 평균색으로 넘어간다. 그대로 두면 멀리서 어른거린다
      const tile = mix(
        select(plain, ash, select(rhombus, select(odd, red, cream), mixed)),
        select(plain, select(granite, vec3(0.5, 0.49, 0.46), vec3(0.291, 0.286, 0.272)), select(rhombus, vec3(0.3, 0.185, 0.13), vec3(0.325, 0.172, 0.105))),
        px.smoothstep(0.5, 1.3),
      )
      // 밟히고 바랜 블록: 흙먼지가 앉아 색이 죽고, 시멘트 알갱이와 껌 자국이 드러난다. 새것 그대로의 색은 장난감처럼 보인다
      const grit = area.noise.sample(p.xz.div(1.17)).toVar('tileGrit')
      const dust = patch.x.mul(0.5).add(grit.y.mul(0.5)).smoothstep(0.3, 0.72).mul(0.3).add(0.2)
      const worn = mix(tile, vec3(0.245, 0.22, 0.185), dust).mul(grit.x.mul(0.44).add(0.78))
      const gum = grit.z.smoothstep(0.735, 0.765).mul(0.15).oneMinus()
      albedo.assign(
        worn
          .mul(gum)
          .mul(key.mul(0.2).add(0.9))
          .mul(
            groove(q.x.add(0.5), 1, 0.03)
              .max(groove(q.y.add(0.5), 1, 0.03))
              .mul(0.5)
              .oneMinus(),
          )
          .mul(patch.y.mul(0.35).add(0.8)),
      )
      rest.assign(vec4(rest.x, 0, 0, 1))
      slope.assign(vec2(0))
    })
    If(paver.greaterThan(0.5), () => {
      // 줄눈: 그늘지고 눅눅한 자리는 이끼, 볕 드는 자리는 마른 모래
      const joint = stepBl(rest.w, 0.86, 0.55)
      const mossy = patch.x.mul(0.65).add(near.z.mul(0.35)).smoothstep(0.47, 0.62)
      albedo.assign(mix(albedo, mix(vec3(0.12, 0.105, 0.078), vec3(0.042, 0.06, 0.02), mossy), joint.mul(mossy.mul(0.4).add(0.35))))
      const grime = stepBl(g.edge.add(near.x.mul(0.35)), 0.55, 0).max(stepBl(g.kerb.add(near.y.mul(0.5)), 0.9, 0.1).mul(0.6))
      albedo.mulAssign(mix(vec3(1), vec3(0.62, 0.58, 0.48), grime.mul(0.55)))
      albedo.mulAssign(near.y.sub(0.5).mul(0.35).add(1))
    })
    If(stone.greaterThan(0.5), () => {
      const u = g.uv.x
      const id = fract(
        sin(
          floor(u)
            .mul(91.7)
            .add(floor(p.x.mul(0.05)).mul(17.3)),
        ).mul(43758.5453),
      )
      // 화강석: 돌마다 밝기가 다르고 검은 알갱이가 박혀 있다
      const at3 = vec2(p.x.add(p.y), p.z.sub(p.y.mul(0.7)))
      const speck = area.noise
        .sample(at3.mul(41))
        .x.mul(0.62)
        .add(area.noise.sample(at3.mul(12)).y.mul(0.38))
      const granite = mix(vec3(0.225, 0.22, 0.21), vec3(0.365, 0.355, 0.338), speck.smoothstep(0.3, 0.7)).mul(id.mul(0.3).add(0.82))
      const seam = groove(u.add(0.5), 1, 0.012)
      const foot = stepBl(g.uv.y, 0.09, 0.02).mul(g.mat.z.equal(1).toFloat())
      albedo.assign(granite.mul(foot.mul(0.55).oneMinus()).mul(seam.mul(0.72).oneMinus()).mul(patch.y.mul(0.5).add(0.72)))
      rough.assign(float(0.74))
    })

    // 풀이 심긴 자리의 바닥: 줄기 사이의 그늘과 마른 풀 부스러기, 흙. 멀어지면 풀까지 함께 본 색(그림 그대로)으로 돌아간다
    const under = stepBl(away, (groundMap.reach as N).mul(0.55), (groundMap.reach as N).mul(0.06))
      .mul(g.is('lawn', 'soil', 'forest_floor'))
      .toVar()
    const litter = mix(vec3(0.04, 0.027, 0.014), vec3(0.022, 0.021, 0.009), near.y).mul(color.y.div(tint.y.mul(0.08)).clamp(0.4, 1.8))
    albedo.assign(mix(albedo, litter, under.mul(groundMap.thick)))

    // 물가: 파도가 적시는 높이까지는 짙고 매끈하다. 자갈과 모래의 젖은 띠가 없으면 물과 뭍이 따로 논다
    const shore = g.is('sand', 'pebble', 'rock', 'concrete_smooth')
    const wet = stepBl(p.y.add(near.z.sub(0.5).mul(0.35)), 0.95, 0.3)
      .mul(shore)
      .toVar('groundWet')
    albedo.mulAssign(mix(vec3(1), vec3(0.34, 0.34, 0.36), wet))
    rough.assign(mix(rough, float(0.56), wet))
    // 흙과 풀밭은 알갱이 사이로 빛이 들어가 겉에서 되비치는 것이 거의 없다. 그대로 두면 검은 흙이 하늘을 비춰 푸른 잿빛이 된다
    const matte = grass.max(g.is('forest_floor')).mul(0.72).oneMinus()
    return mat3(albedo, vec3(rough.clamp(0.04, 1), rest.w, matte), vec3(slope, 0))
  })().toVar('groundSurface')
  const albedo = all.element(0).xyz
  const rest = all.element(1)
  const slope = all.element(2).xy
  m.colorNode = albedo
  // 단단한 포장은 비스듬히 보면 번들거린다. 낮은 해와 등이 길을 따라 멀리까지 비친다
  const g = read(table)
  const slick = g.is('asphalt').add(g.is('paver').mul(0.85)).add(g.is('concrete_ground', 'concrete_slab').mul(0.7)).add(g.is('curb').mul(0.6))
  const rough = slickened(rest.x, slick).toVar('groundGloss')
  m.roughnessNode = rough
  m.specularIntensityNode = rest.z
  m.metalnessNode = float(0)
  m.normalNode = normalMap(vec3(slope.mul(0.5).add(0.5), slope.dot(slope).oneMinus().max(0).sqrt().mul(0.5).add(0.5)))
  m.aoNode = rest.y
  m.envNode = ctx.skyLight(skyBands(besideWall).mul(normalWorld.y.smoothstep(-0.6, 0.2).mul(0.65).add(0.35)), false, true) as never
  const lamps = lampGround(rough)
  m.emissiveNode = albedo.mul(lamps.pool.add(nightFill(area.shade.sample(areaUv()).b.mul(0.9).add(0.5)))).add(lamps.sheen)
  return m
}

/**
 * 땅을 위에서 내려다본 그림(shared/tsl/ground-map)에 찍는 재질. 빛은 셈하지 않고 무늬를 뺀 색과 높이, 갈래만 남긴다.
 */
export const createGroundMapMaterial = (table: MaterialInfo[]) => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-ground-map'
  const g = read(table)
  const base = uniformArray(table.map((t) => new Vector4(t.color[0], t.color[1], t.color[2], 0)))
  const col = varying(attribute('col', 'vec4'))
  const grass = g.is(...GRASS)
  // 포장과 돌에는 잔디의 색을 적는다. 거기에는 풀이 서지 않으므로 쓰이지 않고, 제 색을 적으면 이웃 화소로 번져 경계의 풀이 하얗게 센다
  const hard = g.is('paver', 'concrete_ground', 'concrete_slab', 'curb', 'asphalt')
  const turf = base.element(int(table.findIndex((t) => t.name === 'lawn'))).rgb
  const own = base.element(g.mat.x).rgb.mul(col.rgb).mul(col.rgb)
  const tone = weathered(mix(own, turf, hard), grass.max(hard))
  const lawn = select(g.mat.z.equal(1), float(COVER.field), select(g.mat.z.equal(2), float(COVER.grove), float(COVER.mown)))
  const kind = lawn
    .mul(g.is('lawn'))
    .add(g.is('soil').mul(COVER.wild))
    .add(g.is('forest_floor').mul(COVER.forest))
    .add(g.is('paver', 'concrete_ground', 'concrete_slab').mul(COVER.paved))
    .add(g.is('asphalt').mul(COVER.road))
  // 출력은 아래의 mrt가 정하지만, 노드가 하나도 없는 재질은 three가 유니폼(기준 높이)이 바뀐 것을 모르고 지나친다
  m.colorNode = tone
  return {
    material: m,
    outputs: mrt({
      groundTone: vec4(tone, positionWorld.y.sub((groundMap.at as N).y)),
      groundKind: vec4(kind.add(0.5).div(COVERS), g.edge.div(2), g.kerb.div(4), 1),
    }) as N,
  }
}
