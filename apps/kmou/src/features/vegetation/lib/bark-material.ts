import { FrontSide, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu'
import {
  attribute,
  cross,
  float,
  int,
  mix,
  normalize,
  normalWorld,
  positionWorld,
  smoothstep,
  sqrt,
  texture,
  transformNormalToView,
  uniformArray,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { lampOnLeaves, nightFill } from '../../../shared/tsl/lamps'
import { LAMP_COLOR, maps } from '../../../shared/tsl/world'
import { BARK_COLORS } from './species'
import type { TreeAssets } from './tree-assets'
import { standing } from './tree-material'
import { TALL, forestShade, stand, treeKind } from './tree-stand'
import { screenNoise } from './tree-view'

/** 줄기와 가지. 잎과 다른 재질로 둔다: 구멍을 뚫지 않아 뒤의 잎을 일찍 가리고, 껍질 그림이 사방으로 이어진다 */
export const createBarkMaterial = (assets: TreeAssets, light: (m: MeshStandardNodeMaterial, open: N) => void) => {
  const m = new MeshStandardNodeMaterial({ side: FrontSide })
  m.name = 'tree-bark'
  const T = stand()
  const normal = attribute('normal', 'vec4')
  const axis = attribute('axis', 'vec4')
  const info = attribute('info', 'vec4')
  const S = standing(T, float(0), float(0))
  m.positionNode = S.positionNode
  m.castShadowPositionNode = S.castShadowPositionNode
  const { kind, inForest } = treeKind()
  const layer = assets.layers.element(kind).x
  const out = T.spin(normal.xyz)
  const p1 = varying(vec4(S.shape.lo, S.shape.hi, info.x.mul(forestShade(positionGeometryY(), inForest)), info.y)).toVar()
  const p2 = varying(vec4(layer, lampOnLeaves(S.placed, out), positionGeometryY().mul(TALL), T.random)).toVar()
  const face = varying(transformNormalToView(out))
  const along = varying(transformNormalToView(T.spin(axis.xyz)))
  const n = screenNoise()
  // 줄기는 두 단계의 꼴이 거의 같다. 겹치는 거리의 가운데에서만 짧게 섞는다
  const mid = (t: N): N => smoothstep(0.36, 0.64, t)
  m.maskNode = n.greaterThanEqual(mid(p1.x)).and(n.lessThan(mid(p1.y)))
  const id = int(p2.x.add(0.5))
  // 나무마다 껍질 무늬의 자리를 옮겨 나란히 선 줄기가 같은 무늬를 달지 않게 한다
  const tx = texture(assets.bark, uv().add(varying(vec2(T.random, T.random.mul(7.3)))))
    .depth(id)
    .toVar()
  const dark = uniformArray(BARK_COLORS.map((c) => new Vector3(...c[0])))
  const pale = uniformArray(BARK_COLORS.map((c) => new Vector3(...c[1])))
  const base = mix(dark.element(id), pale.element(id), smoothstep(0.12, 0.72, tx.r))
  // 볕이 덜 드는 밑동에는 이끼가 옅게 앉는다
  const moss = smoothstep(0.45, 0.75, maps.noise.sample(positionWorld.xz.add(positionWorld.y.mul(0.31)).mul(0.11)).x)
    .mul(smoothstep(2.6, 0.2, p2.z))
    .mul(smoothstep(0.3, -0.6, normalWorld.z))
    .mul(0.45)
  const albedo = mix(base, vec3(0.052, 0.066, 0.03).mul(tx.r.mul(1.2).add(0.4)), moss)
    .mul(p2.w.mul(0.4).add(0.78))
    .mul(p1.w.mul(0.5).add(0.5))
    .toVar()
  const F = normalize(face)
  const U = normalize(along)
  const nx = tx.g.mul(2).sub(1)
  const ny = tx.b.mul(2).sub(1)
  m.normalNode = normalize(
    cross(U, F)
      .mul(nx)
      .add(U.mul(ny))
      .add(F.mul(sqrt(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)).max(0.05)))),
  )
  m.colorNode = albedo
  m.roughnessNode = float(0.92)
  m.metalnessNode = float(0)
  const open = p1.z.mul(0.75).add(0.25)
  m.aoNode = tx.a.mul(p1.w)
  m.emissiveNode = albedo.mul(
    vec3(...LAMP_COLOR)
      .mul(p2.y)
      .add(nightFill(open)),
  )
  light(m, open)
  return m
}

const positionGeometryY = (): N => attribute('position', 'vec3').y.div(TALL)
