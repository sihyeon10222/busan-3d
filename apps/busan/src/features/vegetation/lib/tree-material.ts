import { positionPrevious, positionViewDirection } from 'three/tsl'
import { applyCityLight } from '../../city'
import {
  Fn,
  abs,
  attribute,
  cos,
  cross,
  dFdx,
  dFdy,
  float,
  floor,
  int,
  length,
  log2,
  max,
  mix,
  normalize,
  positionGeometry,
  positionView,
  positionWorld,
  saturate,
  select,
  sin,
  smoothstep,
  step,
  texture,
  transformNormalToView,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { maps, world } from '../../../shared/tsl/world'
import { LeafMaterial, SEEP } from './leaf-material'
import type { TreeAssets } from './tree-assets'
import { castRange, forestLook, screenNoise, shapeRange, streetLook, thresholds, treeView } from './tree-view'

/** 넓은 숲에서 얼룩지는 색(원본 bsn_leaf의 노이즈)과 그루마다의 밝기. */
export const leafVariety = (random: N): N => {
  const n = maps.noise.sample(positionWorld.xz.mul(0.02 / 4)).x
  return mix(vec3(1.1, 0.98, 0.8), vec3(0.86, 1.02, 1.05), smoothstep(0.2, 0.8, n)).mul(random.mul(0.36).add(0.82))
}

/** 수관 속의 어두움. scripts/web/make_trees.py의 shade()와 같은 식이어야 단계가 바뀔 때 밝기가 튀지 않는다. */
const crownShade = (seen: N): N => saturate(seen.mul(1.25)).mul(0.9).add(0.1)

/** 숲에서는 이웃 나무가 옆을 막아 아래로 갈수록 어둡다. height는 나무 높이를 1로 본 자리. */
export const forestShade = (height: N, inForest: N): N => mix(float(0.9), smoothstep(0.25, 1.02, height).mul(0.55).add(0.1), inForest)

/**
 * 나무의 빛(2차). 가로수는 홀로 서 있어 수관 속까지 빛이 돈다. 1차의 값을 그대로 쓰면 한낮의 그늘 쪽이 검게 나온다.
 * shade = 수관 속의 어두움(0~1), street = 가로수면 1, 숲 나무면 0. sun과 sky는 햇빛과 하늘빛에 거는 어두움, seep은 잎을 비치고 나오는 몫,
 * shadowAt은 그림자를 읽는 자리다. crownShade의 식은 구운 그림과 짝이라 그대로 두고 그 뒤에서 덜어 낸다.
 */
export const crownLight = (shade: N, street: N) => {
  const of = (k: keyof typeof streetLook): N => mix(forestLook[k], streetLook[k], street)
  const eased = (k: N): N => mix(shade, float(1), k)
  return {
    sun: eased(of('sun')),
    sky: eased(of('sky')),
    seep: of('seep').add(SEEP),
    shadowAt: (base: number): N => positionWorld.add(vec3(world.sunDir).mul(of('shadowReach').add(base))),
    gloss: mix(float(0.1), float(0.7), of('gloss')),
    rough: mix(float(0.8), float(0.62), of('gloss')),
    /** 사진의 잎은 화면의 잎보다 파랑이 많다(G에 대한 B가 0.4, 화면은 0.08). 휘도 쪽으로 조금 당긴다 */
    pale: (albedo: N): N => mix(albedo, vec3(0.86, 1, 0.72).mul(albedo.dot(vec3(0.2126, 0.7152, 0.0722))), of('pale')).mul(of('gain')),
    /** 먼 단계의 그림에는 수관 속 어두움이 밝기에 곱해 구워져 있다. 어두운 화소만 같은 몫으로 올려 단계가 바뀔 때 밝기가 튀지 않게 한다 */
    tone: (baked: N): N => baked.add(float(0.85).sub(baked).max(0).mul(of('sun'))),
  }
}

/** iColor의 넷째 값: 나무 종류 + 숲이면 128 */
export const treeKind = () => {
  const code = attribute('iColor', 'vec4').a.mul(255).add(0.5).floor()
  const inForest = step(128, code)
  return { kind: int(code.sub(inForest.mul(128))), inForest }
}

/** 원형 나무의 키(m). 숲에 심는 종류의 평균 */
export const TALL = 8.2

/**
 * shared의 instanceTransform과 같은 규약(iPos.w = 세로축 회전, iScale.w = 기울기)을 정점 계산이 적게 드는 꼴로 쓴다.
 * 나무는 기울기가 3도 안쪽이라 사인 대신 각도 그대로를 곱한다. 한 화면의 정점이 백만 개를 넘어 이 차이가 보인다.
 */
const stand = () => {
  const ip = attribute('iPos', 'vec4')
  const is = attribute('iScale', 'vec4')
  const c = cos(ip.w).toVar()
  const s = sin(ip.w).toVar()
  const unit = (1.5 * Math.PI) / 180
  const tz = is.w.mod(256).sub(128).mul(unit)
  const tx = floor(is.w.div(256)).sub(128).mul(unit)
  const spin = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
  const g = positionGeometry.mul(is.xyz)
  const color = attribute('iColor', 'vec4')
  return {
    position: spin(vec3(g.x.add(g.y.mul(tz)), g.y, g.z.sub(g.y.mul(tx)))).add(ip.xyz),
    normal: transformNormalToView(varying(spin(attribute('normal', 'vec4').xyz))).normalize(),
    color: varying(color.rgb.mul(color.rgb)),
    random: vec2(ip.x, ip.z).dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract(),
  }
}

/** 바람: 나무 전체가 천천히 기울고 잎 뭉치가 잘게 떤다. */
const sway = (at: N, weight: N): N => {
  const t = treeView.time
  const phase = at.x.mul(0.05).add(at.z.mul(0.037))
  const gust = sin(t.mul(0.9).add(phase))
    .mul(0.6)
    .add(sin(t.mul(2.1).add(phase.mul(2.3))).mul(0.4))
  const bend = positionGeometry.y.max(0).div(9).pow(1.6).mul(gust).mul(0.1)
  const p = positionGeometry
  const flutter = sin(t.mul(4.3).add(p.y.mul(2.1)).add(p.x.mul(1.7)).add(phase))
    .mul(weight.mul(0.045))
    .mul(vec3(0.7, 0.6, -0.5))
  return vec3(bend.mul(0.85), 0, bend.mul(0.5)).add(flutter)
}

/**
 * 가까운·중간 단계의 나무(줄기와 잎 카드). 두 단계는 메시의 userData.range만 다르다.
 * 깊이만 먼저 그리는 방식은 재 보니 정점이 두 배가 되어 오히려 느렸다(숲 한가운데 1280x720에서 +3.2ms 대 +2.5ms).
 */
export const createTreeMaterial = (assets: TreeAssets) => {
  const m = new LeafMaterial('tree')
  const T = stand()
  const at = attribute('iPos', 'vec4').xyz
  const d = treeView.eye.sub(at.add(vec3(0, 4, 0))).length()
  const weight = attribute('normal', 'vec4').w
  const placed = T.position.add(sway(at, weight))
  const shape = thresholds(d, shapeRange())
  const cast = thresholds(d, castRange())
  // 맡은 거리 밖의 나무는 한 점으로 접어 화소를 만들지 않는다
  const fold = (t: { lo: N; hi: N }): N => select(t.lo.greaterThanEqual(1).or(t.hi.lessThanEqual(0)), at, placed)
  m.positionNode = Fn(() => {
    const p = fold(shape).toVar()
    // 시간 누적이 쓰는 앞 프레임 자리. 비워 두면 인스턴스를 옮기기 전 원점 둘레의 자리로 읽힌다
    positionPrevious.assign(p)
    return p
  })()
  m.castShadowPositionNode = fold(cast)

  const at2 = uv()
  // 시간 누적이 계단을 지우므로 한 단계 가까이 또렷한 그림을 쓴다
  const tx = texture(assets.leaf, at2).bias(-0.7).toVar()
  const footprint = max(length(dFdx(at2)), length(dFdy(at2))).mul(assets.leaf.image.width)
  // 줄어든 그림에서는 잎과 틈이 한 화소에 섞인다. 문턱을 넓게 흩뜨려 섞인 비율만큼만 화소를 남긴다(고정 문턱이면 카드가 통째로 차거나 사라진다)
  const shrink = log2(footprint.max(1)).toVar()
  const alpha = tx.a.mul(shrink.mul(0.05).add(1))
  const { inForest } = treeKind()
  // 정점에서 화소로 넘길 수 있는 값이 16개뿐이라 네 개씩 묶는다
  const p1 = varying(vec4(shape.lo, shape.hi, positionGeometry.y.div(TALL), inForest))
  // 옆으로 선 카드는 잎이 가는 줄로 뭉개져 보인다. 눈과 나란해질수록 비운다
  const flat = abs(normalize(cross(dFdx(positionView), dFdy(positionView))).dot(positionViewDirection))
  const isLeaf = at2.y.lessThan(0.75).or(at2.x.lessThan(0.5))
  const edge = select(isLeaf, smoothstep(0.08, 0.34, flat), float(1))
  const n = screenNoise()
  m.maskNode = alpha
    .mul(edge)
    .greaterThan(
      screenNoise(31)
        .sub(0.5)
        .mul(mix(float(0.3), float(0.86), saturate(shrink.div(3))))
        .add(0.5),
    )
    .and(n.greaterThanEqual(p1.x))
    .and(n.lessThan(p1.y))
  m.maskShadowNode = alpha.greaterThan(0.45)

  const tint = varying(attribute('tint', 'vec4'))
  const shade = crownShade(tint.a).mul(forestShade(p1.z, p1.w))
  const lit = crownLight(shade, p1.w.oneMinus())
  const albedo = lit
    .pale(
      tint.rgb
        .mul(tint.rgb)
        .mul(0.5)
        .mul(tx.r.mul(2))
        .mul(T.color.mul(2))
        .mul(leafVariety(varying(T.random))),
    )
    .toVar()
  m.normalNode = normalize(T.normal.add(vec3(tx.g.mul(2).sub(1), tx.b.mul(2).sub(1), 0).mul(0.6)))
  // 눈앞의 잎은 역광에서 환하고, 멀어질수록 속의 어둠과 섞여 옅어진다
  m.paint(albedo, lit.sun, mix(float(1.8), float(0.6), smoothstep(20, 120, positionView.z.negate())), lit.seep)
  m.aoNode = lit.sky
  m.receivedShadowPositionNode = lit.shadowAt(0)
  m.roughnessNode = lit.rough
  m.specularIntensityNode = lit.gloss
  // 가로등 빛에도 수관 속 어두움을 건다. 없으면 밤에 나무가 스스로 빛나는 것처럼 보인다
  applyCityLight(m, albedo.mul(shade).mul(0.45))
  return m
}
