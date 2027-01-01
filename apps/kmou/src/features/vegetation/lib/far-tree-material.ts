import { Vector4 } from 'three/webgpu'
import { asin, positionPrevious } from 'three/tsl'
import {
  Fn,
  atan,
  attribute,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  float,
  floor,
  length,
  log2,
  max,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  saturate,
  select,
  sin,
  sqrt,
  texture,
  transformNormalToView,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { lampOnLeaves } from '../../../shared/tsl/lamps'
import { world } from '../../../shared/tsl/world'
import { LeafMaterial, type TreeLight } from './leaf-material'
import { BARK_COLORS } from './species'
import type { TreeAssets } from './tree-assets'
import { TALL, forestShade, speciesTable, standVariety, treeKind, treeTone } from './tree-stand'
import { castRange, screenNoise, shapeRange, thresholds, treeDistance, treeView } from './tree-view'
import { lean } from './tree-wind'
import { ELEVATIONS, MARGIN, type ViewSheet } from './view-sheet'

const DEG = 180 / Math.PI

/**
 * 먼 나무: 앱이 뜰 때 여러 방향에서 찍어 둔 그림 한 장을 눈 쪽으로 세운다.
 * 그림자를 드리울 때는 같은 그림을 해 쪽으로 세워, 삼각형 두 개로 윤곽이 맞는 그림자를 낸다.
 */
export const createFarTreeMaterial = (assets: TreeAssets, views: ViewSheet, light: TreeLight, soft: boolean) => {
  const m = new LeafMaterial('tree-far')
  const table = uniformArray(assets.frames.map((f, i) => new Vector4(views.row[i], f.center, f.radius, 0)))
  const barks = uniformArray(BARK_COLORS.map(([a, b]) => new Vector4(...a.map((v, i) => v * 0.45 + b[i] * 0.55), 0)))
  const ip = attribute('iPos', 'vec4')
  const is = attribute('iScale', 'vec4')
  const { kind, inForest } = treeKind()
  const info = table.element(kind)
  const wide = is.x.add(is.z).mul(0.5)
  const heart = ip.xyz.add(vec3(0, info.y.mul(is.y), 0))

  /** toward(나무에서 보는 이 쪽) 방향으로 세운 네모의 자리와, 어느 그림을 쓸지 */
  const stand = (toward: N) => {
    const f = normalize(toward)
    const right = normalize(vec3(f.z, 0, f.x.negate()).add(vec3(1e-5, 0, 0)))
    const up = cross(f, right)
    const tall = mix(wide, is.y, up.y)
    const corner = right
      .mul(positionGeometry.x.mul(wide))
      .add(up.mul(positionGeometry.y.mul(tall)))
      .mul(info.z)
    const lx = f.x.mul(cos(ip.w)).sub(f.z.mul(sin(ip.w)))
    const lz = f.x.mul(sin(ip.w)).add(f.z.mul(cos(ip.w)))
    const az = atan(lz, lx)
      .div(2 * Math.PI)
      .add(1)
      .mul(views.azimuths)
    const e = asin(clamp(f.y, -1, 1)).mul(DEG)
    const [a, b, c] = ELEVATIONS
    const el = clamp(e.sub(a).div(b - a), 0, 1).add(clamp(e.sub(b).div(c - b), 0, 1))
    return { f, right, up, corner, pick: vec2(az, el) }
  }

  const card = varying(positionGeometry.xy)
  const inner = 1 - (2 * MARGIN) / views.tile
  const lod = clamp(
    log2(
      max(length(dFdx(card)), length(dFdy(card)))
        .mul(views.tile * 0.5)
        .max(1),
    ).sub(soft ? 0.6 : 0.2),
    0,
    4,
  )
  /** 이웃한 두 방향의 그림을 잡음으로 섞는다. 섞는 너비를 좁혀 두 겹으로 보이는 구간을 줄인다. 반환: 두 그림에서 읽을 자리 */
  const place = (pick: N, row: N, n: N, n2: N): N => {
    const a = floor(pick.x.add(n.mul(0.6).add(0.2))).mod(views.azimuths)
    const e = floor(pick.y.add(n2.mul(0.6).add(0.2))).min(ELEVATIONS.length - 1)
    const at = vec2(card.x.mul(inner * 0.5).add(0.5), card.y.mul(-inner * 0.5).add(0.5))
    return vec2(
      a.add(at.x).div(views.azimuths),
      row
        .round()
        .mul(ELEVATIONS.length)
        .add(e)
        .add(at.y)
        .div(views.rows * ELEVATIONS.length),
    )
  }

  const seen = stand(treeView.eye.sub(heart))
  const d = treeDistance(ip.xyz)
  const shape = thresholds(d, shapeRange())
  const cast = thresholds(d, castRange())
  const fold = (t: { lo: N; hi: N }, p: N): N => select(t.lo.greaterThanEqual(1).or(t.hi.lessThanEqual(0)), ip.xyz, p)
  const up = heart.y.add(seen.corner.y).sub(ip.y)
  const at = (t: N): N => fold(shape, heart.add(seen.corner).add(lean(ip.xyz, up, t)))
  m.positionNode = Fn((b: { needsPreviousData(): boolean }) => {
    const p = at(treeView.time).toVar()
    if (b.needsPreviousData()) positionPrevious.assign(at(treeView.before))
    return p
  })()
  const sunny = stand(world.sunDir)
  // 나무 한가운데보다 뒤에 세워 해를 받는 쪽까지 스스로 가리지 않게 한다
  m.castShadowPositionNode = fold(cast, heart.add(sunny.corner).sub(sunny.f.mul(info.z.mul(wide).mul(0.55))))
  m.receivedShadowPositionNode = positionWorld.add(vec3(world.sunDir).mul(1.6))

  const species = speciesTable(assets.names)(kind)
  const tone = treeTone()
  // 물든 정도의 치우침(그림의 g)이 -1, 0, 1일 때의 색을 정점에서 구해 화소에서 잇는다
  const tint = tone.tint.mul(standVariety())
  const hue = (k: number): N => varying(species.at(saturate(tone.turn.add(species.spread.mul(k)))).mul(tint))
  const [cold, plain, warm] = [hue(-0.9), hue(0), hue(0.9)]
  const wood = varying(barks.element(assets.layers.element(kind).x.toInt()).rgb)
  // 정점에서 화소로 넘길 수 있는 값이 16개뿐이라 네 개씩 묶는다
  const p1 = varying(vec4(seen.pick, info.x, forestShade(info.y.add(positionGeometry.y.mul(info.z).mul(seen.up.y)).div(TALL), inForest))).toVar()
  const p2 = varying(vec4(shape.lo, shape.hi, species.through, lampOnLeaves(heart.add(seen.corner)))).toVar()
  const random = vec2(ip.x, ip.z).dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract()
  const turned = varying(vec4(seen.f, random))
  const facing = normalize(turned.xyz).toVar()
  const right = normalize(vec3(facing.z, 0, facing.x.negate()).add(vec3(1e-5, 0, 0))).toVar()
  const upward = cross(facing, right)
  const n = screenNoise()
  const spot = place(p1.xy, p1.z, soft ? screenNoise(17) : float(0.5), soft ? screenNoise(43) : float(0.5)).toVar()
  const tx = texture(views.tone, spot).level(lod).toVar()
  // 겹쳐 선 나무가 한 화소에서 한꺼번에 뚫리지 않게 그루마다 잡음을 어긋나게 읽는다
  const cut = soft ? screenNoise(31).add(turned.w).fract().sub(0.5).mul(0.75).add(0.5) : float(0.4)
  m.maskNode = tx.a.greaterThan(cut).and(n.greaterThanEqual(p2.x)).and(n.lessThan(p2.y))
  const sun = varying(vec3(sunny.pick, info.x))
  m.maskShadowNode = texture(views.tone, place(sun.xy, sun.z, float(0.5), float(0.5)))
    .level(lod)
    .a.greaterThan(0.42)

  const ink = tx.rgb.div(tx.a.max(0.02)).toVar()
  const form = texture(views.shape, spot).level(lod).rgb.div(tx.a.max(0.02)).toVar()
  const k = ink.g.mul(2).sub(1)
  const hued = mix(mix(plain, cold, saturate(k.negate())), warm, saturate(k))
  const albedo = mix(hued, wood, saturate(ink.b)).mul(ink.r.mul(2)).toVar()
  const nx = form.r.mul(2).sub(1)
  const ny = form.g.mul(2).sub(1)
  const nz = sqrt(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)).max(0.04))
  const normal = right.mul(nx).add(upward.mul(ny)).add(facing.mul(nz)).toVar()
  const leaf = normalize(transformNormalToView(normal)).toVar()
  m.normalNode = normalize(transformNormalToView(normal.add(vec3(0, 0.3, 0))))
  const sky = saturate(form.b.mul(1.12)).toVar()
  m.paint({
    albedo,
    leaf,
    sun: sky.mul(1.15).add(0.12).min(1).mul(p1.w),
    sky: sky.mul(p1.w),
    through: p2.z.mul(ink.b.oneMinus()),
    gloss: float(0),
    blur: float(0.85),
    lamps: p2.w,
  })
  light(m)
  return m
}
