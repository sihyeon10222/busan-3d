import type { Texture } from 'three/webgpu'
import {
  Fn,
  If,
  dot,
  exp,
  float,
  log2,
  max,
  min,
  mix,
  normalize,
  pmremTexture,
  pow,
  reflect,
  saturate,
  select,
  smoothstep,
  sqrt,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { LAMP_COLOR, areaUv, maps, world } from '../../../shared/tsl/world'
import { FOLD, type Mirror } from './mirror'

interface Input {
  P: N
  v: N
  /** 시선의 기울기 = tan(고도) */
  mu: N
  /** 화소에서 보이는 물결의 기울기 */
  slope: N
  /** 화소 안에서 사라진 물결의 기울기 표준편차(한 축) */
  sigma: N
  /** 화소와 프레임마다 다른 0~1의 잡음 */
  seed: N
  /** 면을 보는 쪽으로 더 세우는 기울기. 원본의 눈높이 바다가 쓰는 연출값 */
  lift: N
  /** 보는 쪽을 가리키는 수평 방향 */
  flat: N
  dist: N
  mirror: Mirror
  environment: Texture
  grade: SkyGrade
  /** 하늘을 흐려 읽는 정도 */
  blur: N
}

/** 화각마다의 하늘 연출색. 환경맵에는 확산광용 색(tint)이 곱해져 있어, 물이 비추는 하늘은 그것을 나누고 보이는 하늘의 색을 곱한다. */
export interface SkyGrade {
  low: N
  mid: N
  high: N
  tint: N
}

const STEPS = 6
/** 밤의 물에 비친 불빛은 등의 밝은 심지가 물결마다 되비친 것이라, 넓게 흐린 반사 그림의 평균보다 밝게 보인다(연출값) */
const NIGHT_REFLECTION = 1.8
/** 거리의 불빛이 닿는 높이(m). 이보다 높은 벽까지 빛나게 하면 고층 앞의 물이 통째로 하얗게 뜬다 */
const STREET_TOP = 14
/** 내려다볼 때 물가의 불빛을 더 비추는 몫. 다섯 묶음의 면은 가파른 각에서 낮은 불빛을 거의 놓쳐 항구의 물이 검은 판이 된다 */
const LOOKING_DOWN = 0.8
/** 뒤집힌 카메라로 그린 다리와 건물의 같은 배율. 화소보다 가는 케이블과 트러스는 그림에서 옅어져 더 올린다 */
const NIGHT_MIRROR = 2.5
/** 그림 밖에서는 가장자리의 지형이 끝없이 늘어지므로 비추지 않는다 */
const insideArea = (uv: N): N => {
  const e = uv.sub(0.5).abs()
  return smoothstep(0.49, 0.499, max(e.x, e.y)).oneMinus()
}

/**
 * 물에서 dir 쪽으로 바라본 산과 건물의 윤곽(기울기)과 그 색을 높이 그림에서 여섯 걸음으로 찾는다.
 * 걸음 사이의 띠는 화면 잡음과 시간 누적이 지운다. down = 내려다보는 정도(시선의 세로 성분).
 */
const traceSkyline = (P: N, ahead: N, sigma: N, seed: N, down: N, mirrored: N) => {
  // 물결이 옆으로도 흔들어 주므로 방위를 화소마다 조금씩 틀어 윤곽의 세로 모서리를 푼다.
  // 스치는 각에서는 불빛이 옆으로 거의 퍼지지 않아, 밤에도 낮처럼 틀면 밝은 거리와 어두운 거리가 섞여 빛줄기가 사라진다
  const straight = world.night.mul(smoothstep(0.1, 0.45, down).mul(-0.6).add(0.8)).oneMinus()
  const yaw = seed.mul(7.31).fract().sub(0.5).mul(sigma.mul(1.6).add(0.03)).mul(straight)
  const dir = normalize(ahead.add(vec2(ahead.y.negate(), ahead.x).mul(yaw))).toVar()
  let rise: N = float(0)
  let town: N = float(0)
  /** 윤곽을 이룬 것까지의 거리 */
  let away: N = float(0)
  /** 그 윤곽의 높이(m) */
  let tall: N = float(0)
  /** 처음 만난 뭍의 자리와 거리. 밤의 물가에 늘어선 불빛이 여기 있다 */
  let shore: N = vec3(P.x, P.z, 1e5)
  let s: N = seed.mul(1.25).add(1).mul(22)
  for (let i = 0; i < STEPS; i++) {
    const q = P.xz.add(dir.mul(s))
    const uv = areaUv(vec3(q.x, 0, q.y))
    const roof = maps.rooftop.sample(uv).level(0).r.mul(255).mul(0.8)
    const top = maps.terrain.sample(uv).level(0).r.add(roof).sub(1.5).mul(insideArea(uv))
    // 코앞의 낮은 바위는 걸음이 성겨 몇 칸만 걸린다. 물에 네모난 얼룩이 뜨므로 가까울수록 낮춰 본다
    const t = top
      .div(s)
      .mul(smoothstep(12, 85, s))
      .toVar()
    const higher = smoothstep(-0.003, 0.003, t.sub(rise)).toVar()
    town = mix(town, smoothstep(2, 6, roof), higher)
    away = mix(away, s, higher)
    tall = mix(tall, top, higher)
    shore = select(shore.z.greaterThan(9e4).and(top.greaterThan(0.6)), vec3(q, s), shore).toVar()
    rise = max(rise, t).toVar()
    s = s.mul(2.25)
  }
  const up = vec3(world.hazeSky).div(vec3(0.66, 0.84, 1))
  const beam = vec3(world.hazeSun)
    .mul(4 * Math.PI)
    .div(vec3(0.66, 0.84, 1))
    .mul(world.sunUp)
  // 비친 벽은 이쪽을 보고 있으니, 해가 등 뒤에 있을 때만 햇빛을 받은 벽이 비친다
  const facing = saturate(dot(dir.negate(), vec2(world.sunDir.x, world.sunDir.z)))
  const wall = vec3(0.23, 0.22, 0.21).mul(up.mul(0.6).add(beam.mul(facing).mul(0.1 / Math.PI)))
  // 낮은 물가는 숲이 아니라 바위와 모래다. 숲의 색으로 비추면 갯바위 앞의 물에 검은 얼룩이 진다
  const hill = mix(vec3(0.12, 0.115, 0.1), vec3(0.034, 0.046, 0.02), smoothstep(4, 11, tall)).mul(up.add(beam.mul(facing).mul(0.25 / Math.PI)))
  // 밤에는 물가의 불빛 지도가 비친다. 물에 남는 것은 바닥의 빛 웅덩이가 아니라 그 위의 등이라, 지도의 밝은 가운데를 더 남기려고 세제곱한다(제곱이 본디 세기다)
  const l = maps.lamps.sample(areaUv(vec3(shore.x, 0, shore.y))).level(0).rgb
  const e = l.mul(l).mul(l).toVar()
  const found = select(shore.z.lessThan(9e4), float(1), float(0))
  // 배의 갑판등(파랑)은 쓰지 않는다. 지붕 그림이 넓게 번져 있어 배 옆의 물에 네모난 얼룩이 진다. 배의 등은 반사 그림에 저마다 담긴다
  const lights = vec3(...LAMP_COLOR)
    .mul(e.r.mul(0.017))
    .mul(
      world.night
        .mul(found)
        .mul(NIGHT_REFLECTION)
        .mul(smoothstep(0.1, 0.35, down).mul(LOOKING_DOWN).add(1)),
    )
  const windows = vec3(1, 0.8, 0.52).mul(town.mul(0.0006)).mul(world.night.mul(NIGHT_REFLECTION))
  // 가까운 건물과 배는 반사 그림에 그대로 담긴다. 28m까지 넓혀 둔 지붕 그림으로 또 비추면 배 옆의 물에 둥근 얼룩이 진다
  const own = mix(float(1), max(town.oneMinus(), smoothstep(250, 1200, away)), mirrored).toVar()
  return { rise, own, color: mix(hill, wall, town).add(windows).toVar(), lights: lights.toVar(), street: float(STREET_TOP).div(shore.z).toVar() }
}

/** 화소 안의 면들을 시선 방향의 기울기로 나눈 다섯 묶음: 표준편차의 배수와 정규분포의 무게 */
const FACETS: [number, number][] = [
  [-2, 0.0545],
  [-1, 0.244],
  [0, 0.403],
  [1, 0.244],
  [2, 0.0545],
]

/**
 * 물이 비추는 것: 하늘 -> 높이 그림으로 어림한 산과 시가지 -> (낮게 날 때) 뒤집힌 카메라로 그린 다리와 건물.
 * 화소 안에서 사라진 물결은 다섯 묶음의 면으로 나눠 저마다의 프레넬과 방향으로 더한다. 보는 쪽으로 기운 면이 더 넓게 보이는 것까지
 * 넣으면 수평선 부근의 물이 하늘의 높은 곳을 비추는 것(원본의 lift)과 세로로 늘어지는 반사가 저절로 나온다.
 */
export const skyRadiance = ({
  P,
  v,
  mu,
  slope,
  sigma,
  seed,
  lift,
  flat,
  dist,
  mirror,
  environment,
  grade,
  blur,
}: Input): { radiance: N; transmitted: N; rise: N } => {
  const toward = dot(slope, flat).negate()
  const across = slope.add(flat.mul(toward)).toVar()
  // 뒤로 돌아선 면은 앞 물결에 가려 보이지 않는다
  const a = max(mu.add(toward), sigma.negate()).toVar()
  const rough = sqrt(sigma.mul(blur)).add(0.02).toVar()
  const facet = (k: N) => {
    const tilt = flat.mul(a.add(sigma.mul(k)).add(lift).sub(mu)).sub(across)
    const n = normalize(vec3(tilt.x, 1, tilt.y))
    const r = reflect(v.negate(), n)
    return { n, r: normalize(vec3(r.x, max(r.y, 0.012), r.z)) }
  }
  const skyline = traceSkyline(P, flat.negate(), sigma, seed, v.y, mirror.on)
  let sky: N = vec3(0)
  let area: N = float(1e-5)
  let mirrored: N = float(0)
  const weights: N[] = []
  for (const [k, w] of FACETS) {
    const { n, r } = facet(k)
    const g = max(a.add(sigma.mul(k)), 0)
      .mul(w)
      .toVar()
    const c = saturate(dot(n, v))
    const f = float(0.02).add(float(0.98).mul(pow(c.oneMinus(), 5)))
    const gf = g.mul(f).toVar()
    weights.push(gf)
    area = area.add(g)
    mirrored = mirrored.add(gf)
    // 환경맵의 지평선 아래는 어두운 땅이다. 낮은 방향일수록 덜 흐린 판을 읽어 그 어둠이 섞이지 않게 한다
    const color = mix(mix(vec3(grade.low), vec3(grade.mid), smoothstep(0.02, 0.105, r.y)), vec3(grade.high), smoothstep(0.105, 0.42, r.y)).div(vec3(grade.tint))
    const open = pmremTexture(environment, r, min(rough, sqrt(r.y.mul(0.7)))).rgb.mul(color)
    const rise = r.y.div(max(r.xz.length(), 0.05))
    const soft = sigma.mul(0.7).add(0.004)
    sky = sky.add(
      mix(
        open,
        skyline.color,
        smoothstep(skyline.rise.sub(soft), skyline.rise.add(soft), rise)
          .oneMinus()
          .mul(skyline.rise.greaterThan(0.002).select(float(1), float(0)))
          .mul(skyline.own),
      )
        .add(skyline.lights.mul(mirror.on.mul(-0.8).add(1)).mul(smoothstep(skyline.street.sub(soft), skyline.street.add(soft), rise).oneMinus()))
        .mul(gf),
    )
  }
  const fresnel = mirrored.div(area).toVar('seaFresnel')
  let out: N = sky.div(area).toVar()

  // ---------- 가까운 큰 물체: 반사 그림에서 물결이 흔든 방향을 다시 투영해 읽는다
  const project = (q: N) => {
    const clip = mirror.matrix.mul(vec4(q, 1))
    return vec2(clip.x, clip.y.negate()).div(clip.w).mul(0.5).add(0.5)
  }
  // 물체까지의 거리는 잔잔한 물이 아니라 이 자리의 가운데 면이 바라보는 쪽에서 찾는다
  const uv0 = project(P.add(facet(float(0)).r.mul(300)))
  const m = Fn(() => {
    // 갈라지기 전에 값을 모두 구해 둔다. 가지 안에서 처음 계산되면 바깥에서 쓰는 같은 값이 비어 버린다
    const at = uv0.toVar()
    const from = vec3(P).toVar()
    const away = dist.toVar()
    const spread = sigma.toVar()
    // 어긋나게 읽은 자리의 무게로 고친다. 묶음의 무게를 그대로 쓰면 표준편차의 2.5배에서 빛기둥의 끝이 칼로 자른 듯 끊긴다
    const shift = seed.sub(0.5).toVar()
    const w = weights.map((q, i) => q.mul(exp(shift.mul(-FACETS[i][0]).sub(shift.mul(shift).mul(0.5)))).toVar())
    const directions = FACETS.map(([k]) => facet(seed.sub(0.5).add(k)).r.toVar())
    const acc = vec4(0).toVar()
    // 가장 작은 밉으로 "그림이 통째로 비었는지"를 보고 건너뛰지 않는다. 밉은 홀수 줄을 줄일 때 가장자리를 버리므로,
    // 화면 크기에 따라 그림이 차 있는데도 비었다고 읽혀 반사가 통째로 사라졌다(반사 그림의 너비 700~900화소)
    If(mirror.on.greaterThan(0), () => {
      // 물체까지의 거리는 좁은 밉부터 넓은 밉까지 함께 읽는다. 좁은 것만 쓰면 물체 윤곽 바로 밖에서 거리가 뚝 끊긴다
      const wide = (k: number, weight: number): N => mirror.reach.sample(at).level(k).rg.mul(weight)
      const hit = wide(4, 1).add(wide(6, 0.12)).add(wide(7, 0.03)).add(wide(8, 0.008)).toVar()
      const reach = max(hit.x.div(max(hit.y, 1e-6)).sub(away), 3)
        .min(3000)
        .toVar()
      // 다섯 묶음 사이의 빈틈은 화소마다 조금씩 어긋나게 읽어 메운다. 밉으로 메우면 좁은 주탑의 반사가 옆으로도 퍼져 흐려진다
      const share = reach.div(reach.add(away))
      const lod = log2(max(spread.mul(share).mul(mirror.pixelsPerRadian).mul(0.3), 1))
        .min(4)
        .toVar()
      // 밤의 접은 그림은 묶음 사이의 빈틈을 다 덮을 만큼 길게 읽는다. 옆으로 퍼지는 몫은 내려다볼 때만 크다
      const blur01 = max(spread.mul(share).mul(mirror.pixelsPerRadian), 1).toVar()
      const tall = log2(blur01.div(FOLD))
      const across01 = log2(max(blur01.mul(v.y).mul(0.6), 1))
      lod.assign(mix(lod, max(max(tall, across01), 0).min(4), mirror.folded))
      directions.forEach((r, i) => {
        const q = project(from.add(r.mul(reach))).toVar()
        // 그림 밖을 비추는 면은 하늘과 높이 그림에 맡긴다. 가장자리 화소를 늘려 쓰면 벽 하나가 물 전체를 덮는다
        const edge = q.sub(0.5).abs()
        const inside = smoothstep(0.38, 0.5, max(edge.x, edge.y)).oneMinus()
        const seen = mirror.reach.sample(q).level(lod)
        const gap = seen.x.div(max(seen.y, 0.004)).toVar()
        // 벼랑 위에 서면 뒤집힌 카메라와 물 사이에 내가 선 땅이 끼어든다. 물보다 가까이 있는 것은 물에 비칠 수 없다
        const beyond = smoothstep(0.86, 0.98, gap.div(away))
        acc.addAssign(mirror.color.sample(q).level(lod).mul(w[i].mul(inside).mul(beyond)))
      })
      acc.mulAssign(mirror.on)
    })
    return acc
  })()
    .div(area)
    .toVar()
  out = out.mul(saturate(m.a.div(max(fresnel, 1e-4))).oneMinus()).add(m.rgb.mul(mix(float(1), float(NIGHT_MIRROR), world.night)))
  return { radiance: out, transmitted: fresnel.oneMinus(), rise: skyline.rise }
}
