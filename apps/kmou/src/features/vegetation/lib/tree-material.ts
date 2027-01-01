import { positionPrevious } from 'three/tsl'
import {
  Fn,
  attribute,
  cameraViewMatrix,
  cross,
  dFdx,
  dFdy,
  faceDirection,
  float,
  length,
  log2,
  max,
  mix,
  normalize,
  positionGeometry,
  positionView,
  saturate,
  select,
  smoothstep,
  sqrt,
  texture,
  transformNormalToView,
  uv,
  varying,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { lampOnLeaves } from '../../../shared/tsl/lamps'
import { LeafMaterial, type TreeLight } from './leaf-material'
import type { TreeAssets } from './tree-assets'
import { TALL, forestShade, speciesTable, stand, standVariety, treeKind, treeTone } from './tree-stand'
import { castRange, screenNoise, shapeRange, thresholds, treeDistance, treeView } from './tree-view'
import { windAt } from './tree-wind'

/** 원형 하나의 정점이 갖는 값(tree-shape.ts의 Shape) */
const vertex = () => ({
  normal: attribute('normal', 'vec4'),
  axis: attribute('axis', 'vec4'),
  info: attribute('info', 'vec4'),
})

/**
 * 바람까지 얹은 정점의 자리와, 단계가 겹치는 거리의 문턱. 잎과 줄기가 함께 쓴다.
 * turn(0~1)을 주면 겹치는 거리에서 카드가 저마다의 차례에 통째로 나타나고 사라진다. 화소를 흩어 섞으면 두 단계의 윤곽이 다른 자리에 반투명한 유령이 남는다.
 */
export const standing = (T: ReturnType<typeof stand>, flutter: N, seed: N, turn: N = null) => {
  const { info } = vertex()
  const local = T.place(positionGeometry).toVar()
  const moved = (t: N): N => T.at.add(local).add(windAt(T.at, local.y, info.z, info.w, flutter, seed, t))
  const d = treeDistance(T.at)
  const shape = thresholds(d, shapeRange())
  const cast = thresholds(d, castRange())
  // 맡은 거리 밖의 나무와 차례가 지난 카드는 한 점으로 접어 화소를 만들지 않는다
  const out = (t: { lo: N; hi: N }): N => (turn ? turn.lessThan(t.lo).or(turn.greaterThanEqual(t.hi)) : t.lo.greaterThanEqual(1).or(t.hi.lessThanEqual(0)))
  return {
    shape,
    positionNode: Fn((b: { needsPreviousData(): boolean }) => {
      const gone = out(shape).toVar()
      const p = select(gone, T.at, moved(treeView.time)).toVar()
      // 시간 누적이 쓰는 앞 프레임의 자리. 비워 두면 인스턴스를 옮기기 전 원점 둘레의 자리로 읽힌다
      if (b.needsPreviousData()) positionPrevious.assign(select(gone, T.at, moved(treeView.before)))
      return p
    })(),
    castShadowPositionNode: select(out(cast), T.at, moved(treeView.time)),
    placed: T.at.add(local),
  }
}

/**
 * 가까운 나무의 잎(잔가지 그림을 붙인 접힌 카드). 단계마다 형상과 메시의 userData.range만 다르다.
 */
export const createTreeMaterial = (assets: TreeAssets, light: TreeLight, soft: boolean) => {
  const m = new LeafMaterial('tree')
  const T = stand()
  const { normal, axis, info } = vertex()
  const S = standing(T, normal.w, info.y, info.y.mul(97.31).add(info.z.mul(13.7)).fract())
  m.positionNode = S.positionNode
  m.castShadowPositionNode = S.castShadowPositionNode

  const { kind, inForest } = treeKind()
  const species = speciesTable(assets.names)(kind)
  const tone = treeTone()
  // 카드마다, 큰 가지마다 물든 정도가 다르고 하늘이 보이는 바깥 잎이 먼저 든다
  const turn = tone.turn
    .add(info.y.sub(0.5).mul(species.spread))
    .add(info.z.sub(0.5).mul(species.spread).mul(0.55))
    .add(info.x.sub(0.45).mul(0.35).mul(species.spread))
  // 카드마다, 비탈마다 조금씩 다른 밝기와 색조
  const cast = tone.tint.mul(standVariety()).mul(info.y.mul(7.31).fract().mul(0.34).add(0.83))
  const cA = varying(vec4(species.at(saturate(turn.sub(species.spread.mul(0.3)))).mul(cast), info.x))
  const cB = varying(vec4(species.at(saturate(turn.add(species.spread.mul(0.3)))).mul(cast), species.gloss))
  const height = positionGeometry.y.div(TALL)
  // 수관의 둥근 면: 원형의 가운데에서 바깥으로. 하늘빛과 먼 거리의 햇빛이 읽는다
  const heart = assets.hearts.element(kind)
  const bent = normalize(positionGeometry.sub(vec3(0, heart.x, 0)).div(vec3(heart.y, heart.z, heart.y)))
  const p1 = varying(vec3(forestShade(height, inForest), species.through, info.y.mul(61.7).add(info.z.mul(29.3)).fract())).toVar()
  const bentWorld = T.spin(bent)
  const p2 = varying(vec4(bentWorld, lampOnLeaves(S.placed, bentWorld)))
  const face = varying(transformNormalToView(T.spin(normal.xyz)))
  const along = varying(vec4(transformNormalToView(T.spin(axis.xyz)), axis.w))

  const at = uv()
  const footprint = max(length(dFdx(at)), length(dFdy(at)))
    .mul(assets.leaf.image.width)
    .toVar()
  const shrink = log2(footprint.max(1)).toVar()
  // 시간 누적이 계단을 지우므로 한 단계 가까이 또렷한 그림을 쓴다
  const tx = texture(assets.leaf, at)
    .bias(soft ? -0.8 : -0.4)
    .toVar()
  // 줄어든 그림에서는 잎과 틈이 한 화소에 섞인다. 문턱을 넓게 흩뜨려 섞인 비율만큼만 화소를 남긴다(고정 문턱이면 카드가 통째로 차거나 사라진다).
  // 카드마다 잡음을 어긋나게 읽는다. 같은 잡음이면 겹친 잎이 한 화소에서 한꺼번에 뚫려, 걸을 때 빽빽한 수관 속에 하늘이 흰 점으로 튄다.
  // 시간 누적이 없는 단계에서는 흩뜨리면 점으로 보여 문턱을 낮추기만 한다
  const alpha = tx.a
  const cut = soft
    ? screenNoise(31)
        .add(p1.z)
        .fract()
        .sub(0.5)
        .mul(mix(float(0.2), float(0.8), saturate(shrink.div(2.5))))
        .add(0.5)
    : mix(float(0.5), float(0.3), saturate(shrink.div(3)))
  m.maskNode = alpha.greaterThan(cut)
  m.maskShadowNode = alpha.greaterThan(mix(float(0.5), float(0.32), saturate(shrink.div(3))))

  const id = texture(assets.leafId, at).toVar()
  const albedo = mix(cA.rgb, cB.rgb, saturate(id.r.mul(0.75).add(id.g.mul(0.5)).sub(0.12)))
    .mul(tx.r.mul(2))
    .mul(id.r.mul(0.3).add(0.85))
    .toVar()
  // 잎 한 장의 앞: 카드의 면에 그림의 법선을 얹고, 눈이 보는 쪽으로 돌린다
  const F = normalize(face).toVar()
  const U = normalize(along.xyz.sub(F.mul(F.dot(along.xyz)))).toVar()
  const B = cross(U, F).mul(along.w.sign())
  const nx = tx.g.mul(2).sub(1)
  const ny = tx.b.mul(2).sub(1)
  const nz = sqrt(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)).max(0.05))
  const leaf = normalize(B.mul(nx).add(U.mul(ny)).add(F.mul(nz)))
    .mul(faceDirection)
    .toVar()
  const far = smoothstep(9, 55, positionView.z.negate()).toVar()
  const up = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz
  m.normalNode = normalize(
    cameraViewMatrix
      .mul(vec4(normalize(p2.xyz), 0))
      .xyz.mul(0.75)
      .add(leaf.mul(mix(float(0.55), float(0.15), far)))
      .add(up.mul(0.3)),
  )
  const seen = saturate(cA.w.mul(1.12)).toVar()
  m.paint({
    albedo,
    leaf,
    // 가까이는 그림자 그림이 잎 사이의 그늘을 만든다. 수관 속의 어두움은 조금만 보탠다
    sun: smoothstep(0, 0.42, seen).mul(0.72).add(0.28).mul(p1.x),
    sky: seen.mul(p1.x),
    through: p1.y,
    gloss: cB.w,
    blur: far.mul(0.85),
    lamps: p2.w,
  })
  light(m)
  return m
}
