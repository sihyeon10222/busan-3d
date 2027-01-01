import { DoubleSide, MeshPhysicalNodeMaterial, PhysicalLightingModel, Vector4 } from 'three/webgpu'
import { positionViewDirection } from 'three/tsl'
import { COVER, COVERS, canopyUv, groundMap } from '../../../shared/tsl/ground-map'
import { lampOnLeaves, nightFill } from '../../../shared/tsl/lamps'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  Fn,
  attribute,
  cameraPosition,
  cos,
  dot,
  float,
  mix,
  normalView,
  positionGeometry,
  pow,
  saturate,
  select,
  sin,
  smoothstep,
  step,
  transformNormalToView,
  uniformArray,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { LAMP_COLOR, maps as area } from '../../../shared/tsl/world'
import { WIND, again, createScatter, gust, meadow, readGround } from './scatter'
import type { Layer } from './window'

interface Light {
  lightDirection: N
  lightColor: N
  reflectedLight: { directDiffuse: N }
}

/** 풀의 햇빛: 앞면의 확산에, 해를 마주 볼 때 잎을 뚫고 나와 끝이 환해지는 빛을 더한다 */
class BladeLighting extends PhysicalLightingModel {
  constructor(
    private albedo: N,
    private tip: N,
  ) {
    super()
  }

  override direct({ lightDirection, lightColor, reflectedLight }: Light) {
    const nl = dot(normalView, lightDirection)
    const front = saturate(nl.add(0.12).div(1.12))
    const toward = pow(saturate(dot(positionViewDirection, lightDirection.negate())), 4)
    const through = this.albedo
      .mul(vec3(1.3, 1.25, 0.6))
      .mul(toward.mul(1.1).add(0.1))
      .mul(this.tip)
    reflectedLight.directDiffuse.addAssign(vec3(lightColor).mul(this.albedo.mul(front).add(through)).div(Math.PI))
  }
}

class BladeMaterial extends MeshPhysicalNodeMaterial {
  tip: N = float(0)
  body: N = vec3(0.05)

  override setupLightingModel() {
    return new BladeLighting(this.body, this.tip) as never
  }
}

/** 땅의 갈래마다 풀의 키(m), 나는 비율, 마른 줄기의 몫, 폭의 배율 */
const GROWTH: Record<keyof typeof COVER, [number, number, number, number]> = {
  none: [0, 0, 0, 1],
  mown: [0.07, 1, 0.08, 1],
  field: [0.17, 0.92, 0.5, 1.1],
  grove: [0.085, 0.95, 0.26, 1],
  wild: [0.34, 0.85, 0.34, 1.4],
  forest: [0.2, 0.2, 0.55, 1.5],
  paved: [0, 0, 0, 1],
  road: [0, 0, 0, 1],
}

export interface BladeOptions extends Layer {
  seed: number
  /** 포기의 반지름과 줄기의 폭(m) */
  spread: number
  width: number
  /** 멀리서 줄기 하나가 화소보다 가늘어지지 않게 거리 1m마다 넓히는 폭(m) */
  widen: number
  /** 키 큰 풀을 땅의 그림에 맞춰 어둡게 하는 몫 */
  calm: number
}

/** 풀 한 겹. 정점 셰이더가 칸마다 한 포기를 세우고, 땅의 그림에서 높이와 색과 갈래를 읽어 키를 정한다 */
export const createGrassMaterial = (o: BladeOptions) => {
  const m = new BladeMaterial({ side: DoubleSide })
  m.name = 'grass'
  // 앞뒤 면을 따로 두 번 그리지 않는다
  m.forceSinglePass = true
  const field = createScatter(o, o.seed)
  const growth = uniformArray(Object.keys(COVER).map((k) => new Vector4(...GROWTH[k as keyof typeof COVER])))
  if (Object.keys(COVER).length > COVERS) throw new Error('땅의 갈래 수가 다르다')

  const side = positionGeometry.x
  const t = positionGeometry.y
  const own = attribute('blade', 'vec4')
  // 줄기마다의 난수 셋
  const key = field.hash.z.add(positionGeometry.z.mul(0.6180339)).fract().toVar()
  const r1 = again(key, 17.31).toVar()
  const r2 = again(key, 43.77).toVar()
  const spin = field.hash.z.mul(6.2832)
  const [c, s] = [cos(spin), sin(spin)]
  const root = field.root.add(vec2(own.x.mul(c).sub(own.y.mul(s)), own.x.mul(s).add(own.y.mul(c))).mul(o.spread)).toVar()
  const g = readGround(root)
  const grow = growth.element(g.cover).toVar()
  const clump = area.noise.sample(root.div(19)).level(0).toVar()
  const fine = area.noise.sample(root.div(5.3)).level(0).toVar()
  const shade = groundMap.canopy.sample(canopyUv(root)).level(0).toVar()
  const isGrove = g.cover.equal(COVER.grove).or(g.cover.equal(COVER.forest)).toFloat()
  const isWild = g.cover.equal(COVER.wild).toFloat()
  // 물가의 비탈: 억새처럼 키가 크고 마른 풀이 무더기로 선다
  const shore = isWild.mul(smoothstep(3.2, 5.5, g.y).oneMinus()).toVar()
  // 사람이 밟는 가장자리와 소나무 밑, 볕이 안 드는 자리는 성기다
  const trodden = smoothstep(0.02, 0.5, g.edge.add(fine.x.mul(0.35)))
  const lack = clump.x.mul(0.6).add(fine.y.mul(0.4))
  const share = grow.y
    .mul(mix(float(1), smoothstep(0.3, 0.52, lack), isGrove.mul(0.7).add(isWild.mul(0.45)).add(shore.mul(0.3)).min(0.95).add(0.05)))
    .mul(mix(float(0.55), float(1), trodden))
    .mul(shade.g.mul(0.5).add(shade.r.mul(0.25)).oneMinus())
  const away = field.away(root, g.y).toVar()
  const alive = step(r1, share).mul(g.inside.toFloat())
  // 소나무 밑에는 마른 솔잎이 눕는다. 자리의 일부를 풀 대신 쓴다
  const needle = step(again(key, 91.7), shade.g.mul(0.8).min(0.6)).mul(isGrove).toVar()
  const show = field.fade(away, r2).mul(g.inside.toFloat())
  const tall = grow.x
    .mul(r2.mul(0.75).add(0.6))
    .mul(mix(fine.z.mul(0.7).add(0.65), clump.y.mul(1.5).add(0.3), isWild))
    .mul(mix(float(0.5), float(1), trodden))
    .mul(shore.mul(0.9).add(1))
  const longer = isWild.max(g.cover.equal(COVER.field).toFloat()).toVar()
  // 키 큰 풀은 끝나는 거리로 갈수록 키부터 낮춘다. 그대로 두면 눈높이에서 본 풀밭이 한 줄로 뚝 끊긴다
  const sink = smoothstep(0.25, 1, away.div((groundMap.reach as N).max(1)))
    .mul(longer)
    .mul(0.78)
    .oneMinus()
  const high = tall.mul(sink).mul(show).mul(alive).mul(needle.oneMinus()).toVar()
  const straw = show.mul(needle).mul(r1.mul(0.07).add(0.07)).toVar()

  const a = own.z.add(spin).toVar()
  const lean = own.w.mul(mix(float(1), float(0.75), isWild)).toVar()
  const dir = vec2(cos(a), sin(a)).toVar()
  // 옆으로 선 줄기는 선 하나로 가늘어진다. 카메라 쪽으로 반쯤 돌려 몸통이 보이게 한다
  const view = vec2(root.x.sub(cameraPosition.x), root.y.sub(cameraPosition.z)).normalize()
  const across = vec2(view.y.negate(), view.x)
  const perp0 = vec2(dir.y.negate(), dir.x)
  const perp = perp0
    .add(across.mul(select(perp0.dot(across).lessThan(0), float(-0.8), float(0.8))))
    .normalize()
    .toVar()
  const thick = float(o.width)
    .mul(grow.w)
    .mul(r1.mul(0.5).add(0.75))
    .add(away.mul(o.widen))
    .mul(smoothstep(0, 0.25, high.add(straw).div(tall.max(0.02))))
  const taper = t.pow(1.7).mul(0.92).oneMinus()
  const placed = (time: N): N => {
    const w = gust(root, time)
    const shiver = sin(time.mul(5.3).add(root.x.mul(3.1)).add(root.y.mul(2.3)).add(key.mul(6))).mul(0.16)
    const push = w.mul(0.55).add(0.25).add(shiver).mul(high).mul(high.mul(1.6).add(0.12)).mul(t.mul(t))
    const reach = dir.mul(high.mul(lean).mul(t.mul(t))).add(vec2(...WIND).mul(push))
    const stand = vec3(reach.x, high.mul(t).mul(lean.mul(t).mul(0.3).oneMinus()), reach.y)
    const lie = vec3(dir.x.mul(straw).mul(t), straw.mul(r2.mul(0.08).add(0.03)).add(t.mul(straw).mul(r1.sub(0.4)).mul(0.12)), dir.y.mul(straw).mul(t))
    const body = select(needle.greaterThan(0.5), lie, stand)
    const w2 = select(needle.greaterThan(0.5), float(0.0016).add(away.mul(o.widen)).mul(step(0.001, straw)), thick.mul(step(0.004, high)))
    return vec3(root.x, g.y, root.y)
      .add(body)
      .add(vec3(perp.x, 0, perp.y).mul(side.mul(w2).mul(taper)))
  }
  m.positionNode = movedPosition(placed(meadow.time), placed(meadow.last))

  // 색은 발밑의 땅에서 읽는다. 풀이 끝나는 자리에서 땅의 그림으로 이어진다
  const dry = step(again(key, 63.1), grow.z.add(shore.mul(0.35)).mul(clump.z.mul(0.9).add(0.55))).toVar()
  const lum = g.color.dot(vec3(0.2126, 0.7152, 0.0722))
  const hue = mix(vec3(0.72, 1, 0.62), vec3(1.02, 1.02, 0.8), r1)
  const green = g.color.mul(hue).mul(r2.mul(0.45).add(0.68))
  // 마른 줄기도 반은 발밑의 색을 따른다. 정해 둔 짚빛만 쓰면 누런 풀밭에서 풀이 끝나는 자리에 다른 색의 띠가 진다
  const strawy = mix(vec3(1.3, 1.02, 0.6).mul(lum), g.color.mul(1.15), 0.6).mul(r2.mul(0.45).add(0.85))
  const brown = mix(vec3(0.062, 0.032, 0.016), vec3(0.15, 0.082, 0.038), r2)
  // 키 큰 풀은 위로 선 끝이 볕을 더 받아 땅의 그림보다 밝다. 풀을 끄고 켠 화면의 평균을 견줘(먼 자리에서 1.3배) 그만큼(calm) 낮춘다
  const tint = varying(mix(mix(green, strawy, dry).mul(longer.mul(-o.calm).add(1)), brown, needle))
  const up = varying(vec2(t, needle))
  // 세모 하나짜리 줄기는 넓은 밑동이 넓이의 거의 다라, 밝은 쪽을 일찍 시작해야 전체가 땅보다 어두워지지 않는다
  const dark = mix(float(0.55), float(1.38), smoothstep(0, 0.5, up.x))
  const albedo = tint.mul(mix(dark, float(1), up.y)).toVar('blade')
  m.body = albedo
  m.tip = up.x.mul(up.y.oneMinus())
  m.colorNode = albedo
  m.normalNode = transformNormalToView(
    varying(vec3(dir.x.mul(lean).mul(-0.35).add(perp.x.mul(side).mul(0.42)), 1, dir.y.mul(lean).mul(-0.35).add(perp.y.mul(side).mul(0.42)))),
  ).normalize()
  m.roughnessNode = float(0.62)
  m.specularIntensityNode = up.x.mul(up.y.oneMinus()).mul(0.18)
  m.aoNode = mix(float(0.7), float(1), smoothstep(0, 0.5, up.x)).max(up.y)
  const lamp = varying(lampOnLeaves(vec3(root.x, g.y, root.y), vec3(0, 1, 0)))
  m.emissiveNode = Fn(() =>
    albedo.mul(
      vec3(...LAMP_COLOR)
        .mul(lamp)
        .add(nightFill(float(1.1), false)),
    ),
  )()
  return { material: m, field }
}
