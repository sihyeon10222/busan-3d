import { Vector3, Vector4 } from 'three/webgpu'
import { asin, positionPrevious } from 'three/tsl'
import { applyCityLight } from '../../city'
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
  saturate,
  select,
  sin,
  smoothstep,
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
import { maps, world } from '../../../shared/tsl/world'
import { LeafMaterial } from './leaf-material'
import type { TreeAssets } from './tree-assets'
import { TALL, forestShade, leafVariety, crownLight, treeKind } from './tree-material'
import { castRange, screenNoise, shapeRange, thresholds, treeView } from './tree-view'

const DEG = 180 / Math.PI

/**
 * 먼 나무: 여덟 방위 x 네 높이에서 구운 그림 한 장을 눈 쪽으로 세운다.
 * 그림자를 드리울 때는 같은 그림을 해 쪽으로 세워, 삼각형 두 개로 윤곽이 맞는 그림자를 낸다.
 */
export const createFarTreeMaterial = (assets: TreeAssets) => {
  const { views } = assets
  const m = new LeafMaterial('tree-far')
  const kinds = views.row.map((r) => views.rows[r])
  const table = uniformArray(kinds.map((k, i) => new Vector4(views.row[i], k.center, k.radius, assets.names[i].startsWith('shrub') ? 1 : 0)))
  const tints = uniformArray(kinds.map((k) => new Vector3(...k.color)))
  const ip = attribute('iPos', 'vec4')
  const is = attribute('iScale', 'vec4')
  const ic = attribute('iColor', 'vec4')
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
      .mul(views.az)
    const e = asin(clamp(f.y, -1, 1)).mul(DEG)
    // 구운 높이(4, 24, 48, 78도) 사이의 자리(0~3)
    const [a, b, c, g] = views.el
    const el = clamp(e.sub(a).div(b - a), 0, 1)
      .add(clamp(e.sub(b).div(c - b), 0, 1))
      .add(clamp(e.sub(c).div(g - c), 0, 1))
    return { f, right, up, corner, pick: vec2(az, el) }
  }

  const card = varying(positionGeometry.xy)
  const cols = views.az * views.el.length
  const inner = 1 - 4 / views.tile
  // 휴대폰 단계는 그림을 절반으로 줄여 올린다. 본래 크기로 세면 한 단계 더 흐린 그림을 읽어 나무가 매끈한 덩어리가 된다
  const tile = assets.sheet.image.width / cols
  const texels = max(length(dFdx(card)), length(dFdy(card)))
    .mul(tile * 0.5)
    .toVar()
  const lod = clamp(log2(texels.max(1)).sub(0.4), 0, 4)
  // 그림의 화소가 화면보다 커지면 수관이 매끈한 덩어리로 번진다. 읽는 자리를 잎 크기의 잡음으로 흔들어 가장자리와 속을 잎처럼 흩는다
  const grain = card.mul(tile / 40)
  const ruffle = vec2(maps.noise.sample(grain).w, maps.noise.sample(grain.add(0.37)).w)
    .sub(0.5)
    .mul(smoothstep(0.55, 1, texels).oneMinus())
    .mul(13 / tile)
  /** 이웃한 두 그림을 잡음으로 섞는다. 섞는 너비를 좁혀 두 겹으로 보이는 구간을 줄인다 */
  const sheet = (pick: N, row: N, n: N, n2: N): N => {
    const a = floor(pick.x.add(n.mul(0.5).add(0.25))).mod(views.az)
    const e = floor(pick.y.add(n2.mul(0.5).add(0.25))).min(views.el.length - 1)
    const at = vec2(card.x.mul(inner * 0.5).add(0.5), card.y.mul(-inner * 0.5).add(0.5))
      .add(ruffle)
      .clamp(0.002, 0.998)
    return texture(assets.sheet, vec2(e.mul(views.az).add(a).add(at.x).div(cols), row.round().add(at.y).div(views.rows.length))).level(lod)
  }

  const seen = stand(treeView.eye.sub(heart))
  const d = treeView.eye.sub(heart).length()
  const shape = thresholds(d, shapeRange())
  const cast = thresholds(d, castRange())
  const fold = (t: { lo: N; hi: N }, p: N): N => select(t.lo.greaterThanEqual(1).or(t.hi.lessThanEqual(0)), ip.xyz, p)
  m.positionNode = Fn(() => {
    const p = fold(shape, heart.add(seen.corner)).toVar()
    positionPrevious.assign(p)
    return p
  })()
  const sunny = stand(world.sunDir)
  // 나무 한가운데보다 뒤에 세워 해를 받는 쪽까지 스스로 가리지 않게 한다
  m.castShadowPositionNode = fold(cast, heart.add(sunny.corner).sub(sunny.f.mul(info.z.mul(wide).mul(0.55))))

  // 정점에서 화소로 넘길 수 있는 값이 16개뿐이라 네 개씩 묶는다
  // 덤불은 줄기가 없다. 높이를 그대로 쓰면 아래에서 줄기 높이로 읽혀 통째로 나무껍질 색이 된다
  const height = mix(info.y.add(positionGeometry.y.mul(info.z).mul(seen.up.y)).div(TALL), float(0.6), info.w)
  const p1 = varying(vec4(seen.pick, info.x, height)).toVar()
  const random = vec2(ip.x, ip.z).dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract()
  const p2 = varying(vec4(shape.lo, shape.hi, random, inForest)).toVar()
  const facing = normalize(varying(seen.f)).toVar()
  const right = normalize(vec3(facing.z, 0, facing.x.negate()).add(vec3(1e-5, 0, 0))).toVar()
  const up = cross(facing, right)
  const n = screenNoise()
  const tx = sheet(p1.xy, p1.z, screenNoise(17), screenNoise(43)).toVar()
  m.maskNode = tx.a
    .greaterThan(
      screenNoise(31)
        .sub(0.5)
        .mul(mix(float(0.3), float(0.8), saturate(lod.div(2))))
        .add(0.46),
    )
    .and(n.greaterThanEqual(p2.x))
    .and(n.lessThan(p2.y))
  const sun = varying(vec3(sunny.pick, info.x))
  m.maskShadowNode = sheet(sun.xy, sun.z, float(0.5), float(0.5)).a.greaterThan(0.4)

  // 그림에는 잎의 평균색만 곱하므로 줄기 높이에서는 나무껍질 색으로 바꾼다
  const wood = smoothstep(0.17, 0.23, p1.w)
  const shade = forestShade(p1.w, p2.w)
  const lit = crownLight(shade, p2.w.oneMinus())
  const albedo = lit
    .pale(
      mix(vec3(0.07, 0.061, 0.053), varying(tints.element(kind).mul(ic.rgb.mul(ic.rgb)).mul(2)), wood)
        .mul(lit.tone(tx.r.mul(2)))
        .mul(leafVariety(p2.z)),
    )
    .toVar()
  const nx = tx.g.mul(2).sub(1)
  const ny = tx.b.mul(2).sub(1)
  const nz = sqrt(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)).max(0.04))
  m.normalNode = normalize(transformNormalToView(right.mul(nx).add(up.mul(ny)).add(facing.mul(nz))))
  // 수관 속의 어두움은 밝기에 이미 곱해 구웠다
  m.paint(albedo, lit.sun, float(0.6), lit.seep)
  m.aoNode = lit.sky
  // 네모 한 장이라 제자리에서 읽으면 해를 받는 쪽까지 스스로 가린다
  m.receivedShadowPositionNode = lit.shadowAt(1.2)
  m.roughnessNode = lit.rough
  m.specularIntensityNode = lit.gloss
  // 가로등 빛에도 수관 속 어두움을 건다. 없으면 밤에 나무가 스스로 빛나는 것처럼 보인다
  applyCityLight(m, albedo.mul(shade).mul(0.45))
  return m
}
