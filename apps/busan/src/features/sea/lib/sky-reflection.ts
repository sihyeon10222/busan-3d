import type { Texture } from 'three/webgpu'
import { device } from '../../../shared/lib/device'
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
  smoothstep,
  sqrt,
  step,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { cityUv, lampsOn, maps, world } from '../../../shared/tsl/world'
import type { BridgeLights } from './bridge-lights'
import { FOLD, type Mirror } from './mirror'
import { LANDED, SHORE_REACH, STRIDE, reachSteps } from './shore-march'

interface Input {
  P: N
  v: N
  /** 시선의 기울기 = tan(고도) */
  mu: N
  /** 화소에서 보이는 물결의 기울기 */
  slope: N
  /** 화소 안에서 사라진 물결의 기울기 표준편차(한 축) */
  sigma: N
  /** 해와 불빛을 비추는 면의 같은 값. sigma에 든 내려다보는 각의 연출 몫을 뺐다. 그 몫까지 쓰면 불빛 기둥이 발밑까지 늘어진다 */
  facing: N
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
  /** 밤의 물에 비친 물가 불빛의 세기(0이면 비추지 않는다) */
  columns: N
  /** 먼 물체의 반사를 세로로 흩는 정도(0 = 전처럼 또렷하게) */
  scatter: N
  /** 물가의 불빛 그림(노드). rgb = 색 x 세기의 제곱근, a = 물가까지의 거리의 제곱근 */
  lights: N
  /** 화소 하나가 차지하는 각(rad) */
  pixel: N
  /** 바다 위 다리의 불빛. 낮은 단계에서는 비추지 않는다 */
  bridges: BridgeLights | null
  /** 비친 하늘에 곱하는 색. 비친 건물과 다리에는 곱하지 않는다(곱하면 흰 벽이 붉게 비친다) */
  tint: N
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
/** 뒤집힌 카메라로 그린 다리와 건물의 같은 배율. 화소보다 가는 케이블과 트러스는 그림에서 옅어져 더 올린다 */
const NIGHT_MIRROR = 1.7
/** 그림 밖에서는 가장자리의 지형이 끝없이 늘어지므로 비추지 않는다 */
const insideCity = (uv: N): N => {
  const e = uv.sub(0.5).abs()
  return smoothstep(0.49, 0.499, max(e.x, e.y)).oneMinus()
}

/**
 * 물에서 dir 쪽으로 바라본 산과 건물의 윤곽(기울기)과 그 색을 높이 그림에서 여섯 걸음으로 찾는다.
 * 걸음 사이의 띠는 화면 잡음과 시간 누적이 지운다. down = 내려다보는 정도(시선의 세로 성분).
 */
const traceSkyline = (P: N, ahead: N, sigma: N, seed: N, down: N) => {
  // 물결이 옆으로도 흔들어 주므로 방위를 화소마다 조금씩 틀어 윤곽의 세로 모서리를 푼다.
  // 스치는 각에서는 불빛이 옆으로 거의 퍼지지 않아, 밤에도 낮처럼 틀면 밝은 거리와 어두운 거리가 섞여 빛줄기가 사라진다
  const straight = world.night.mul(smoothstep(0.1, 0.45, down).mul(-0.6).add(0.8)).oneMinus()
  const yaw = seed.mul(7.31).fract().sub(0.5).mul(sigma.mul(1.6).add(0.03)).mul(straight)
  const dir = normalize(ahead.add(vec2(ahead.y.negate(), ahead.x).mul(yaw))).toVar()
  let rise: N = float(0)
  let town: N = float(0)
  let s: N = seed.mul(1.25).add(1).mul(22)
  for (let i = 0; i < STEPS; i++) {
    const q = P.xz.add(dir.mul(s))
    const uv = cityUv(vec3(q.x, 0, q.y))
    const roof = maps.rooftop.sample(uv).level(0).r.mul(255).mul(0.8)
    const top = maps.terrain.sample(uv).level(0).r.add(roof).sub(1.5).mul(insideCity(uv))
    const t = top.div(s).toVar()
    const higher = smoothstep(-0.003, 0.003, t.sub(rise)).toVar()
    town = mix(town, smoothstep(2, 6, roof), higher)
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
  const hill = vec3(0.034, 0.046, 0.02).mul(up.add(beam.mul(facing).mul(0.25 / Math.PI)))
  const windows = vec3(1, 0.8, 0.52).mul(town.mul(0.0006)).mul(world.night.mul(NIGHT_REFLECTION))
  return { rise, color: mix(hill, wall, town).add(windows).toVar() }
}

/** 물가의 거리 그림의 칸(m). scripts/web/bake_shore_lights.py와 같아야 한다 */
const SHORE_CELL = 16
/** 먼 물가의 기둥이 옅어지는 정도(1이면 실제대로 거리에 반비례) */
const COLUMN_FLAT = 0.85

/**
 * 밤의 물가에 늘어선 불빛. 시선이 물가와 만나는 자리를 물가까지의 거리로 짚어 가며 찾는다. 높이 그림의 성긴 걸음은 화소마다 다른 깊이에 닿아
 * 이웃한 불빛의 색이 섞이고 회백색 판이 된다. 색과 세기는 그 물가에 실제로 선 등과 간판의 것이다(lights의 rgb).
 * 반환: 불빛의 색 x 밝기, 불빛 꼭대기의 기울기
 */
const shoreLights = (P: N, ahead: N, dist: N, pixel: N, lights: N): { color: N; street: N } => {
  const out = Fn(() => {
    const steps = reachSteps(device.tier)
    const from = vec2(P.xz).toVar()
    const dir = normalize(ahead).toVar()
    const result = vec4(0, 0, 0, 1).toVar()
    If(world.night.greaterThan(0.01), () => {
      const s = float(4).toVar()
      const left = float(SHORE_REACH).toVar()
      for (let i = 0; i < steps; i++) {
        // 이미 물가에 붙은 화소는 더 읽지 않는다. 걸음을 늘린 값은 모서리를 스치는 시선만 치른다
        If(left.greaterThan(LANDED), () => {
          const q = from.add(dir.mul(s))
          const a = lights.sample(cityUv(vec3(q.x, 0, q.y))).level(0).a
          left.assign(a.mul(a).mul(SHORE_REACH))
          s.addAssign(left.mul(STRIDE))
        })
      }
      const at = from.add(dir.mul(s.add(4))).toVar()
      const uv = cityUv(vec3(at.x, 0, at.y)).toVar()
      // 화소 하나가 덮는 물가의 너비. 먼 물가의 색은 평균으로 넘어가 반짝이지 않는다
      const wide = s.add(dist).mul(pixel).toVar()
      const c = lights
        .sample(uv)
        .level(log2(max(wide.div(SHORE_CELL), 1)))
        .rgb.pow(2)
        .toVar()
      // 색을 짙게 한다. 물결이 불빛을 넓게 흩어 놓아 옅은 색은 노출을 곱한 뒤 모두 흰빛으로 보인다
      c.mulAssign(mix(vec3(1), c.div(max(c.r, max(c.g, max(c.b, 1e-4)))), 0.6))
      // 한 칸 안에서도 등과 등 사이가 비어 있다. 고르면 기둥이 서지 않고 물 전체가 물든다(평균 1에 가깝다)
      const lump = maps.noise.sample(at.mul(0.14 / 32)).level(log2(max(wide.mul(2), 1))).w
      // 물가에 다 붙지 못한 화소도 끄지 않는다. 문턱이 좁으면 비친 불빛이 물가와 떨어져 바다 한가운데 조각으로 뜬다.
      // 먼 물가일수록 물결이 옆으로도 흩어 놓으므로 넓게 받는다
      const landed = smoothstep(s.mul(0.02).add(12), s.mul(0.09).add(50), left).oneMinus()
      result.assign(
        vec4(
          c
            .mul(pow(lump.mul(2), 3).min(4))
            .mul(landed)
            .mul(insideCity(uv))
            // 해질녘에는 하늘이 물을 밝혀 불빛 기둥이 옅다. 불빛을 세 배로 켜는 배율을 다 곱하지 않는다
            .mul(lampsOn.min(1.4)),
          float(STREET_TOP).div(s),
        ),
      )
    })
    return result
  })().toVar('shoreLights')
  return { color: out.xyz, street: out.w }
}

/**
 * 물가의 불빛 띠(기울기 0에서 street까지)를 비추는 물결 면의 몫 x 프레넬. aim = 가운데 면이 비추는 기울기, sigma = 면 기울기의 표준편차.
 * 비추는 기울기는 면 기울기의 두 배로 흔들리는 정규분포다. 하늘처럼 다섯 묶음으로 나누면 묶음 사이의 기울기에서 불빛이 비어, 기둥이 물가 앞에서 끊겼다 다시 나타난다.
 * 띠가 물결의 흔들림보다 좁을수록(먼 물가) 몫이 준다. 그대로 두면 3km 밖의 기둥이 보이지 않아 지수로 누른다(연출값)
 */
const columnShare = (aim: N, street: N, sigma: N, mu: N): N => {
  const half = street.mul(0.5).toVar()
  const spread = sigma.mul(2).pow(2).add(half.pow(2)).sqrt().add(0.004).toVar()
  const near = exp(aim.sub(half).div(spread).pow(2).mul(-0.5))
  const c = saturate(max(mu, 0).add(half.min(0.3)).mul(0.5))
  return near.mul(street.div(street.add(spread.mul(2))).pow(COLUMN_FLAT)).mul(pow(c.oneMinus(), 5).mul(0.98).add(0.02))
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
  facing,
  seed,
  lift,
  flat,
  dist,
  mirror,
  environment,
  grade,
  blur,
  columns,
  lights: shore,
  pixel,
  scatter,
  bridges,
  tint,
}: Input): { radiance: N; transmitted: N; rise: N } => {
  const toward = dot(slope, flat).negate()
  const across = slope.add(flat.mul(toward)).toVar()
  // 뒤로 돌아선 면은 앞 물결에 가려 보이지 않는다
  const a = max(mu.add(toward), sigma.negate()).toVar()
  const rough = sqrt(sigma.mul(blur)).add(0.02).toVar()
  const night = world.night
  const facet = (k: N) => {
    const tilt = flat.mul(a.add(sigma.mul(k)).add(lift).sub(mu)).sub(across)
    const n = normalize(vec3(tilt.x, 1, tilt.y))
    const r = reflect(v.negate(), n)
    // 아래로 향한 반사는 앞의 물결을 다시 만난다. 그 물결에는 낮에는 하늘이 비치지만, 밤에는 불빛이 거의 없다
    const raw = r.y.div(max(r.xz.length(), 0.05))
    const open = mix(float(1), smoothstep(-0.03, 0.008, raw).mul(0.88).add(0.12), night)
    return { n, r: normalize(vec3(r.x, max(r.y, 0.012), r.z)), free: r, raw, open }
  }
  // 옆으로 기운 물결은 비치는 방위도 옆으로 튼다. 기둥의 가장자리가 물결대로 들쭉날쭉해진다
  const aside = flat
    .negate()
    .sub(across.mul(v.y.mul(2)))
    .toVar()
  const lights = shoreLights(P, aside, dist, pixel, shore)
  const skyline = traceSkyline(P, flat.negate(), sigma, seed, v.y)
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
    const open = pmremTexture(environment, r, min(rough, sqrt(r.y.mul(0.7))))
      .rgb.mul(color)
      .mul(tint)
    const rise = r.y.div(max(r.xz.length(), 0.05))
    const soft = sigma.mul(0.7).add(0.004)
    sky = sky.add(
      mix(
        open,
        skyline.color,
        smoothstep(skyline.rise.sub(soft), skyline.rise.add(soft), rise)
          .oneMinus()
          .mul(skyline.rise.greaterThan(0.002).select(float(1), float(0))),
      ).mul(gf),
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
    const still = project(from).toVar()
    const away = dist.toVar()
    const spread = sigma.toVar()
    const w = weights.map((q) => q.toVar())
    // 수 km 밖에서는 물결의 가려짐과 공기까지 겹쳐 형체가 남지 않는다
    const far = smoothstep(1200, 5000, dist).mul(scatter).mul(-0.6).add(1).toVar()
    const directions = FACETS.map(([k]) => {
      const q = facet(seed.sub(0.5).add(k))
      // 아래로 향한 면을 지평선 바로 위 한 방향으로 모으면 먼 다리와 크레인이 물에 거꾸로 또렷이 찍힌다. 앞 물결에서 한 번 더 튄 것으로 보고
      // 위로 접으면 면마다 다른 높이를 비춰 세로로 흩어진다
      const y = mix(max(q.free.y, 0.012), sqrt(q.free.y.mul(q.free.y).add(0.012 * 0.012)), scatter)
      return vec4(normalize(vec3(q.free.x, y, q.free.z)), q.open.mul(far)).toVar()
    })
    const acc = vec4(0).toVar()
    // 반사 그림이 통째로 비어 있으면(먼바다) 읽지 않는다. 둘레만 보고 건너뛰면 밉의 칸 모양대로 반사가 계단으로 잘린다
    If(mirror.reach.sample(at).level(9).g.mul(mirror.on).greaterThan(0.0002), () => {
      // 물체까지의 거리는 좁은 밉부터 넓은 밉까지 함께 읽는다. 좁은 것만 쓰면 물체 윤곽 바로 밖에서 거리가 뚝 끊긴다
      const wide = (k: number, weight: number): N => mirror.reach.sample(at).level(k).rg.mul(weight)
      const hit = wide(4, 1).add(wide(6, 0.12)).add(wide(7, 0.03)).add(wide(8, 0.008)).toVar()
      const reach = max(hit.x.div(max(hit.y, 1e-6)).sub(away), 3)
        .min(3000)
        .toVar()
      // 먼 물에서는 앞에 있는 배와 둑이 섞여 평균이 물보다 가깝게 나온다. 그러면 물체가 코앞에 있는 셈이 되어 퍼지지 않은 상이 거꾸로 찍힌다.
      // 잔잔한 물이라면 비쳤을 자리의 거리를 밉마다 따로 읽어 가장 먼 것을 쓴다
      const remote = smoothstep(500, 1800, away).mul(scatter).toVar()
      If(remote.greaterThan(0.01), () => {
        for (const k of [3, 5, 7]) {
          const s = mirror.reach.sample(still).level(k)
          const behind = s.x.div(max(s.y, 0.004)).sub(away).min(3000)
          reach.assign(max(reach, behind.mul(remote).mul(step(0.004, s.y))))
        }
      })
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
        const q = project(from.add(r.xyz.mul(reach))).toVar()
        // 그림 밖을 비추는 면은 하늘과 높이 그림에 맡긴다. 가장자리 화소를 늘려 쓰면 벽 하나가 물 전체를 덮는다
        const edge = q.sub(0.5).abs()
        const inside = smoothstep(0.47, 0.5, max(edge.x, edge.y)).oneMinus()
        const seen = mirror.reach.sample(q).level(lod)
        const gap = seen.x.div(max(seen.y, 0.004)).toVar()
        // 벼랑 위에 서면 뒤집힌 카메라와 물 사이에 내가 선 땅이 끼어든다. 물보다 가까이 있는 것은 물에 비칠 수 없다
        const beyond = smoothstep(0.86, 0.98, gap.div(away))
        acc.addAssign(mirror.color.sample(q).level(lod).mul(w[i].mul(inside).mul(beyond).mul(r.w)))
      })
      acc.mulAssign(mirror.on)
    })
    return acc
  })()
    .div(area)
    .toVar()
  out = out.mul(saturate(m.a.div(max(fresnel, 1e-4))).oneMinus()).add(m.rgb.mul(mix(float(1), float(NIGHT_MIRROR), world.night)))
  // 뒤집힌 카메라의 그림에는 가로등과 간판의 빛줄기가 없다. 그림이 덮은 물가의 물에도 불빛을 더해야 기둥이 물가에서 끊기지 않고 이어진다
  out = out.add(lights.color.mul(columns).mul(columnShare(a.mul(2).sub(mu), lights.street, facing, mu)))
  if (bridges) out = out.add(bridges.read({ P, ahead: aside, aim: a.mul(2).sub(mu), sigma: facing, mu, dist, pixel, seed }))
  return { radiance: out, transmitted: fresnel.oneMinus(), rise: skyline.rise }
}
