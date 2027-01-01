import { Color, DoubleSide, MeshBasicNodeMaterial, Matrix4, PerspectiveCamera, Vector2, type DataArrayTexture, type Texture } from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import { lum, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  abs,
  attribute,
  cameraPosition,
  dot,
  exp,
  float,
  fract,
  log2,
  max,
  mix,
  mrt,
  normalize,
  positionGeometry,
  positionWorld,
  pow,
  saturate,
  screenCoordinate,
  sin,
  smoothstep,
  sqrt,
  step,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { cityUv, cloudShade, farCeiling, lampLight, maps, world } from '../../../shared/tsl/world'
import type { BridgeLights } from './bridge-lights'
import { glintCells } from './glint-cells'
import type { Mirror } from './mirror'
import { shoreFoam } from './shore-foam'
import { skyRadiance } from './sky-reflection'
import type { WaveField } from './wave-field'

/** 하늘 연출색은 look 기능이 world에 내놓으면 그것을 쓴다. 없으면 변화 없음(1) */
const skyGrade = () => {
  const shared = world as unknown as Partial<Record<'skyLow' | 'skyMid' | 'skyHigh' | 'skyTint', { value: Color }>>
  const one = () => uniform(new Color(1, 1, 1))
  return { low: shared.skyLow ?? one(), mid: shared.skyMid ?? one(), high: shared.skyHigh ?? one(), tint: shared.skyTint ?? one() }
}

/**
 * 낮은 해의 그늘 가장자리를 해에 직각인 쪽으로 푸는 폭(m, 한쪽). 그늘 천장은 4m 칸이라 수백 m로 늘어진 고층의 그늘은 옆 가장자리가 톱니로 선다.
 * 해의 겉보기 크기 때문에 1km 떨어진 물체의 그늘은 실제로도 10m쯤 번진다
 */
const SHADE_EDGE = 10

/** 밤의 고른 반짝임의 상한. 달빛은 약해 해처럼 흰 판이 되지 않는다 */
const MOON_CAP = 0.85

/** 매 프레임 sea.ts가 갱신하는 값 */
export const createSeaUniforms = () => ({
  t: uniform(0),
  /** 카메라 바로 아래의 점과 바라보는 방위 */
  eye: uniform(new Vector2()),
  yaw: uniform(new Vector2(0, 1)),
  /** 안쪽 고리의 배율. 카메라가 높을수록 넓힌다 */
  spread: uniform(1),
  /** 눈높이 시점의 물빛을 쓰는 정도(0 = 항공 물빛) */
  eyeLevel: uniform(0),
  /** 그 가운데 만과 항만의 물빛. 원본은 수십 m만 올라가도 항공 물빛을 쓴다 */
  eyeColor: uniform(0),
  /** 정밀 구역의 모래가 켜져 있으면 1. 광안리 물가가 그 모래에 맞춰 옮겨 간다 */
  heroSand: uniform(0),
  /** 물결이 실제로 솟는 정도 */
  relief: uniform(1),
  viewProjection: uniform(new Matrix4()),
  previousViewProjection: uniform(new Matrix4()),
  /** 화소 하나가 차지하는 각(rad) */
  pixel: uniform(0.001),
  /** 항공 시점의 물결: 세기(0~1, 너울 대신 쓴다)와 화소보다 작은 물결의 기울기 분산 */
  airSwell: uniform(0.6),
  airVariance: uniform(0.006),
  /** 내려다볼수록 커지는 몫. 원본의 요철은 스치는 각에서 눌려 있다 */
  airSteep: uniform(0.3),
  /** 스치는 각의 반사를 줄이는 정도. 원본이 먼 물의 굴절률을 낮춘 것에 해당한다 */
  airMirror: uniform(0.93),
  sky: skyGrade(),
  /** 눈높이 바다에서 면을 보는 쪽으로 세우는 정도: 만의 물가, 만의 난바다, 외해 */
  bayLift: uniform(0.7),
  bayOff: uniform(0.2),
  oceanLift: uniform(0.22),
  /** 만의 물결 세기: 1.5m 아래의 잔물결과 1~8m의 물결. 원본의 만에는 잔물결이 없고 1~8m가 뚜렷하다 */
  bayFine: uniform(0.8),
  bayWave: uniform(2.6),
  /** 외해의 같은 두 물결과 너울 */
  oceanFine: uniform(1.1),
  oceanWave: uniform(1.6),
  oceanSwell: uniform(0.55),
  /**
   * 물빛의 세기. 크게 두면(1.5) 물 전체가 고르게 밝은 하늘색 종이가 된다. 사진의 바다색은 거의 하늘 반사가 만들고 물속에서 나오는 빛은 조금만 얹힌다.
   * 하늘에 대한 비로 맞췄다(docs/web/v2/work_water.md 3절)
   */
  body: uniform(0.5),
  /**
   * 낮에 비친 하늘에 곱하는 색. 사진의 바다는 잿빛 청록인데 하늘을 그대로 비추면 붉은 기가 없는 남색 잉크가 된다(네 짝의 빨강이 사진의 1/5~7/10).
   * 물결은 지평선의 흰 공기와 구름, 거품의 잔 조각까지 섞어 비추지만 여기서 비추는 것은 맑은 하늘뿐이라 그 몫을 색으로 메운다
   */
  mirrorTint: uniform(new Color(1.9, 1.1, 0.68)),
  /** 해가 낮아질수록 물빛에 더하는 몫(해 높이 50도에서 0, 30도 아래에서 이 값). 낮은 해는 물에 들기 전에 많이 튕겨 나가 오후의 바다가 사진보다 어두웠다 */
  bodyLow: uniform(0.4),
  /** 스치는 각에서도 남는 물빛의 몫. 0이면 프레넬이 정한 만큼만 나온다 */
  bodyThrough: uniform(0.6),
  /** 만의 너울 */
  baySwell: uniform(0.4),
  /** 망원으로 내려다보면 1 */
  tele: uniform(0),
  /** 윤슬을 점으로 나누는 정도. 0이면 고른 번짐만 남는다 */
  glintDots: uniform(0.9),
  /**
   * 수면 1m2의 반짝임 수(기울기 밀도 1마다). 해의 겉보기 크기에서 셈한 반짝이는 넓이의 몫은 밀도 1마다 1.7e-5이고 반짝임 하나를 0.3~1cm2로 보면 0.17~0.5다.
   * 크면 낮은 곳에서도 점이 잘고 많아져 광택이 되고, 작으면 높은 곳까지 낱개의 점이 남는다.
   * 셈한 0.5로 두면 60~200m 높이에서 크기가 같은 흰 점이 물결과 상관없이 고르게 깔려 색종이를 뿌린 듯했다. 반짝임은 물마루마다 여럿이 줄지어 나므로
   * 점이 서로 메울 만큼 크게 두어 물결이 만든 밝기(물마루의 조각과 줄)가 드러나게 한다
   */
  glintFacets: uniform(8),
  /** 윤슬이 물마루와 바람결을 따라 뭉치는 정도 */
  glintClump: uniform(1),
  /** 켜진 점 하나의 밝기 상한(노출을 곱한 값). 화면의 흰색이 1쯤이라 그보다 밝아야 번짐(bloom)이 잡는다 */
  glintPeak: uniform(2.2),
  /** 밤에 그 밝기에 곱하는 값. 달빛은 약해서 해와 같은 봉우리를 주면 드문 흰 조각이 눈처럼 흩어진다 */
  glintNight: uniform(0.12),
  /** 달빛 길의 세기 */
  moonGain: uniform(0.4),
  /**
   * 고른 반짝임의 상한(노출을 곱한 값). 해 쪽 바다가 넓은 흰 판으로 넘치지 않고, 넘는 몫은 점의 밝기로만 남는다.
   * 낮게 두면(0.32) 해의 길이 눌려 평평해지고 점이 바다 전체에 고르게 깔린다. 멀리서 점이 광택으로 녹으므로 길 한가운데가 흰빛까지 올라가도 된다
   */
  glintCap: uniform(0.9),
  /** 내려다볼 때 해를 비추는 물결의 기울기 분산(두 축의 합). 바람 5m/s의 바다가 0.03쯤이다 */
  glintVariance: uniform(0.015),
  /** 분산(두 축의 합)에서 반짝임의 퍼짐(한 축)으로 가는 배율. 0.5가 정규분포다. 화소 안에서 그려진 물결이 이미 길을 넓히므로 그보다 좁혀 해 아래로 모은다 */
  glintSpread: uniform(0.28),
  /** 꼬리가 긴 몫. 조금만 있어도 해에서 먼 바다에 드문 흰 점이 눈처럼 흩어진다 */
  glintTail: uniform(0),
  glintGain: uniform(0.27),
  /** 물가의 파도 줄을 겹으로, 바위 해안의 흰 파도를 넓게 하는 정도 */
  surf: uniform(1),
  /** 구름 그늘이 바다에 지는 정도 */
  cloudShade: uniform(1),
  /** 내려다볼 때 반사의 세기 */
  airGain: uniform(0.95),
  /** 화소가 0.2~3m인 거리에서 보이는 거친 결의 세기 */
  chop: uniform(0.3),
  chopEye: uniform(2),
  /** 둘러싸인 만이 어두워지는 정도 */
  airShelter: uniform(1),
  /** 낮은 해 쪽의 물이 어두워지는 정도 */
  airSunSide: uniform(0.3),
  blur: uniform(0.6),
  /** 먼 다리와 배의 반사를 물결이 세로로 흩는 정도. 0이면 거꾸로 선 상이 또렷이 찍힌다 */
  mirrorScatter: uniform(1),
  /** 밤의 물에 비친 물가 불빛의 세기. 0이면 비추지 않는다 */
  nightColumns: uniform(0.014),
})
export type SeaUniforms = ReturnType<typeof createSeaUniforms>

export interface SeaMaps {
  /**
   * 크기가 같은 두 그림을 쌓은 배열(그림 표본기를 하나 아낀다).
   * 층 0 = global/sea_ctrl.webp: 해안 거리, 해변, 잔잔함. 알파는 오후에 다리 그늘이 없는 몫
   * 층 1 = sea/shore.webp: 부호 있는 물가 거리, 너울, 정밀 모래의 물가 거리. 알파는 늦은 오후에 다리 그늘이 없는 몫
   */
  coast: DataArrayTexture
  /** sea/lights.webp: 물가에 선 등과 간판의 색 x 세기(제곱근). 알파는 물가까지의 거리(제곱근) */
  lights: Texture
  /** global/sea_sat.webp: 위성 바다색. 알파는 한낮에 다리 그늘이 없는 몫(그림이 작아 8m 칸을 20m로 줄여 싣는다) */
  sat: Texture
  environment: Texture
}

const turn = (a: number) => [Math.cos(a), Math.sin(a)] as const
/** 북항 정밀 구역과 D6 부두 둘레의 물 높이(원본 WATER = 0.3m)가 미치는 자리: 중심(동, 남), 반지름 */
const RAISED: [number, number, number][] = [
  [-2350, 420, 900],
  [-1250, 1300, 800],
]

export const seaLevelAt = (x: number, z: number) => {
  let k = 0
  for (const [cx, cz, r] of RAISED) {
    const t = Math.min(1, Math.max(0, (r * 1.7 - Math.hypot(x - cx, z - cz)) / (r * 0.7)))
    k = Math.max(k, t * t * (3 - 2 * t))
  }
  return k * 0.3
}

const level = (p: N): N => {
  let k: N = float(0)
  for (const [x, z, r] of RAISED) k = max(k, smoothstep(r, r * 1.7, p.sub(vec2(x, z)).length()).oneMinus())
  return k.mul(0.3)
}

/** 바다. 원본의 네 가지 물(항공 bsn_sea, 눈높이 hk_sea, 항만 pk:water, 외해 tj:sea)을 너울과 카메라 높이로 이어 하나로 만든다. */
export const createSeaMaterial = (
  waves: WaveField,
  mirror: Mirror,
  m: SeaMaps,
  u: SeaUniforms,
  options: { glint: boolean; bridges: BridgeLights | null } = { glint: true, bridges: null },
) => {
  const inside = (uv: N) => smoothstep(0.47, 0.5, max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5)))).oneMinus()

  const tick = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (frameId % 32) * 5.588)
  const seed = fract(sin(dot(screenCoordinate.xy.add(tick), vec2(12.9898, 78.233))).mul(43758.5453)).toVar()
  const eyeDistance = cameraPosition.sub(positionWorld).length()
  const close = eyeDistance.lessThan(90)
  /** 화소 하나의 너비(m)가 이보다 크면 그 판의 물결은 그리지 않는다. 아래 keep()의 끝값과 같다 */
  const GONE = [0.25, 0.8, 5]
  /** 물결 판 하나를 돌리고 줄여 읽는다. 기울기는 축이 돌아간 만큼 되돌린다. 반환: (기울기 x, z, 높이, 기울기 제곱) */
  const tap = (k: number, p: N, angle: number, scale: number, lod?: N): N => {
    const [c, s] = turn(angle)
    const q = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).mul(scale / waves.periods[k])
    const v = (
      lod === undefined ? waves.sample(k, q, seed, close, smoothstep(GONE[k] * 0.35, GONE[k], eyeDistance.mul(u.pixel))) : waves.sampleLevel(k, q, lod)
    ).toVar()
    return vec4(v.x.mul(c).add(v.y.mul(s)), v.y.mul(c).sub(v.x.mul(s)), v.z.div(scale), v.w)
  }

  /** 자리마다의 물결 세기: 너울이 드는 정도, 갇힌 물, 바람결 */
  const climate = (p: N, uv: N, ctrl: N, shore: N) => {
    const on = inside(uv)
    const swell = mix(float(1), smoothstep(0.24, 0.8, shore.y), on)
    const calm = ctrl.z.mul(on).mul(u.tele.mul(-0.7).add(1))
    // 바람결: 주기가 서로 맞지 않는 세 겹을 다른 각도로 겹쳐 되풀이가 보이지 않게 한다
    const streak = (a: number, period: number, ch: 'x' | 'y') => {
      const [c, s] = turn(a)
      const q = vec2(p.x.mul(c).sub(p.y.mul(s)).mul(0.36), p.x.mul(s).add(p.y.mul(c)))
      return maps.noise.sample(q.div(period).add(vec2(u.t.mul(0.35 / period), 0)))[ch]
    }
    const gust = stepBl(
      streak(0.4, 610, 'x')
        .mul(0.45)
        .add(streak(0.62, 1730, 'y').mul(0.4))
        .add(streak(0.2, 177, 'y').mul(0.15)),
      0.4,
      0.6,
    )
    return {
      on,
      swell: mix(u.airSwell, mix(swell, float(0.7), u.tele), u.eyeLevel),
      // 망원으로 내려다본 바다(gwangalli_M5)는 원본에서 모두 만의 물이다
      open: mix(swell, float(0.6), u.tele),
      // 광안대교 둘레까지는 만의 물이고, 그 바깥부터 외해의 물이다
      ocean: mix(float(1), smoothstep(0.72, 0.86, shore.y), on).mul(u.tele.oneMinus()),
      calm,
      gust: mix(gust.mul(mix(float(0.16), float(0.6), u.eyeLevel)).add(mix(float(0.42), float(0.2), u.eyeLevel)), float(0.5), u.tele.mul(0.7)),
    }
  }
  const amplitudes = (c: { swell: N; open: N; ocean: N; calm: N; gust: N }, d: N) => {
    const k = mix(float(1), float(0.45), c.calm).mul(mix(float(0.75), float(1), max(smoothstep(6, 90, d), u.tele)))
    const g = c.gust
    // 항만(1), 만, 외해의 값을 너울이 드는 정도로 잇는다. 정점과 화소가 같은 식을 쓰므로 솟은 물결과 음영이 어긋나지 않는다
    const kind = (bay: N, ocean: N) => mix(mix(float(1), bay, smoothstep(0.06, 0.3, c.open)), ocean, c.ocean)
    const fine = mix(float(1), kind(u.bayFine, u.oceanFine), u.eyeLevel)
    const wave = mix(float(1), kind(u.bayWave, u.oceanWave), u.eyeLevel)
    const swell = mix(float(1), kind(u.baySwell, u.oceanSwell), u.eyeLevel)
    return {
      small: mix(float(0.85), float(1.45), c.swell).mul(g.mul(0.9).add(0.45)).mul(k).mul(fine),
      // 항 안에도 바람이 만든 잔물결은 있다. 눈높이에서 너무 잔잔하면 물이 색종이로 보인다(air 23, 25)
      medium: mix(mix(float(0.12), float(0.32), u.eyeLevel), float(1.35), c.swell)
        .mul(g.mul(0.75).add(0.55))
        .mul(k)
        .mul(wave),
      // 원본의 항공 바다에는 긴 물결이 거의 없다. 높은 곳에서 보면 긴 물결일수록 빗금무늬로 되풀이가 드러난다
      large: mix(float(0.06), float(0.8), c.swell)
        .add(smoothstep(0.88, 1, c.swell).mul(1.4))
        .mul(k)
        .mul(swell)
        .mul(mix(float(0.35), float(1), u.eyeLevel)),
    }
  }

  const layer = (k: number): N => texture(m.coast).depth(k)

  // ---------- 정점: 판을 카메라 아래에 놓고, 눈높이에서는 물결 높이만큼 들어 올린다
  const g = positionGeometry
  const ring = attribute('ring', 'float')
  const local = vec2(g.x.mul(u.yaw.y).sub(g.z.mul(u.yaw.x)), g.x.mul(u.yaw.x).add(g.z.mul(u.yaw.y))).mul(mix(float(1), u.spread, ring))
  const xz = local.add(u.eye).toVar()
  const vUv = cityUv(vec3(xz.x, 0, xz.y))
  const vCtrl = layer(0).sample(vUv).level(0)
  const vShore = layer(1).sample(vUv).level(0)
  const vd = mix(vShore.x, vShore.z, u.heroSand).mul(127.5).sub(16)
  const va = amplitudes(climate(xz, vUv, vCtrl, vShore), vd)
  const reach = local.length()
  // 격자 간격보다 짧은 물결은 밉으로 걸러 정점이 물결 사이를 미끄러질 때 출렁이지 않게 한다
  const lod = (period: number) => log2(max(reach.mul(mix(float(0.024), float(0.05), smoothstep(80, 110, reach))).mul(waves.size / period), 1))
  const h1 = tap(1, xz, 0.35, 1, lod(23))
    .z.mul(va.medium)
    .add(tap(1, xz, 2.1, 1.37, lod(16.8)).z.mul(va.medium).mul(0.6))
  const h2 = tap(2, xz, 0.25, 1, lod(131)).z.mul(va.large)
  const relief = u.relief.mul(smoothstep(140, 380, reach).oneMinus()).mul(smoothstep(-2, 14, vd))
  const height = h1.add(h2).mul(relief)
  // 해변에서는 물이 모래의 비탈을 얇게 타고 오른다. 어디까지 오를지는 화소 셰이더가 물결의 박자로 자른다
  const climb = vd
    .negate()
    .clamp(0, 5)
    .mul(0.1)
    .add(smoothstep(0, 4, vd.abs()).oneMinus().mul(0.04))
    .mul(step(0.5, vCtrl.y))
    .mul(smoothstep(110, 150, reach).oneMinus())
  const mat = new MeshBasicNodeMaterial()
  mat.name = 'sea'
  mat.side = DoubleSide
  mat.positionNode = vec3(xz.x, level(xz).add(height).add(climb).add(0.03), xz.y)

  // ---------- 화소
  const P = positionWorld
  const p = P.xz
  const uv = cityUv(P)
  const ctrl = layer(0).sample(uv)
  const shore = layer(1).sample(uv)
  const cl = climate(p, uv, ctrl, shore)
  const beach = ctrl.y.mul(cl.on).toVar('beach')
  const far = mix(float(400), ctrl.x.mul(ctrl.x).mul(400), cl.on)
  const near = mix(shore.x, shore.z, u.heroSand).mul(127.5).sub(16)
  const d = mix(near, far, smoothstep(80, 105, far)).toVar('shoreDistance')
  const view = cameraPosition.sub(P).toVar()
  const dist = view.length().toVar()
  const v = view.div(dist).toVar()
  const flat = normalize(v.xz.add(vec2(1e-5, 0))).toVar()
  /** 시선의 기울기 = tan(고도) */
  const mu = max(v.y, 0.0005).div(max(v.xz.length(), 0.02)).toVar()

  const amp = amplitudes(cl, d)
  const s1 = tap(0, p, 0, 1).toVar()
  const s2 = tap(0, p, 1.9, 0.61).toVar()
  const m1 = tap(1, p, 0.35, 1).toVar()
  const m2 = tap(1, p, 2.1, 1.37).toVar()
  const l1 = tap(2, p, 0.25, 1).toVar()
  const l2 = tap(2, p, -0.5, 0.37).toVar()
  // 판이 되풀이되는 무늬는 물결 몇 개가 화소 하나에 들 때쯤 끄고, 꺼진 만큼을 거칠기로 옮긴다
  const footprint = dist.mul(u.pixel).toVar()
  // 스치는 각에서는 판의 되풀이가 앞뒤로 눌려 부챗살처럼 모이므로 더 일찍 끈다
  const grazing = footprint.div(pow(max(v.y, 0.01), 0.4))
  const keep = (a: number, b: number, size: N = footprint) => smoothstep(a, b, size).oneMinus()
  const kS = keep(0.05, GONE[0])
  const kM = keep(0.16, GONE[1], grazing)
  const kL = keep(1, GONE[2])
  // 물결 판이 꺼지는 거리(화소 0.2~3m)에서 원본에 남아 있는 2~5m의 거친 결. 되풀이가 133m라 바둑판이 보이지 않는 노이즈로 만든다.
  // 밝기는 보는 쪽으로 기운 정도가 정하므로 그 방향의 기울기만 구한다
  // 눈높이에서는 스치는 각 때문에 물결 판이 더 일찍 꺼지므로 그 자리부터 잇는다
  const chopWeight = mix(
    smoothstep(0.15, 0.55, footprint).mul(u.chop),
    smoothstep(0.2, 0.7, grazing).mul(u.chopEye).mul(u.eyeColor.mul(0.8).add(0.2)),
    // 망원으로 당긴 물도 스치는 각이라 물결 판이 먼저 꺼진다. 빼면 결 없는 색종이가 된다(air 22)
    u.eyeLevel,
  ).mul(smoothstep(1.4, 3.6, footprint).oneMinus())
  const ripple = (q: N) =>
    maps.noise.sample(q.mul(0.24 / 32)).w.add(maps.noise.sample(vec2(q.x.mul(0.8).sub(q.y.mul(0.6)), q.x.mul(0.6).add(q.y.mul(0.8))).mul(0.41 / 32)).w.mul(0.6))
  const chop = ripple(p.add(flat.mul(0.7)))
    .sub(ripple(p.sub(flat.mul(0.7))))
    .mul(chopWeight)
  const wS = amp.small
  const wM = amp.medium
  const wL = amp.large
  const slope = s1.xy
    .mul(wS)
    .add(s2.xy.mul(wS).mul(0.8))
    .mul(kS)
    .add(m1.xy.mul(wM).add(m2.xy.mul(wM).mul(0.6)).mul(kM))
    .add(l1.xy.mul(wL).add(l2.xy.mul(wL).mul(0.8)).mul(kL))
    .add(flat.mul(chop))
    .toVar('seaSlope')
  const lost = (a: N, w: N, k: N) =>
    a.w
      .sub(a.xy.dot(a.xy).mul(k.mul(k)))
      .max(0)
      .mul(w.mul(w))
  // 물결 판에 없는 파장의 몫. 원본은 이것을 법선을 보는 쪽으로 세우는 값(lift)으로 대신했다
  const steep = mu
    .mul(mu)
    .min(0.3)
    .mul(smoothstep(0.6, 1.6, mu).mul(-0.6).add(1))
    .mul(smoothstep(1500, 6000, dist).mul(-0.65).add(1))
  const calmer = mix(float(1), float(0.45), cl.calm)
  const airBase = u.airVariance.add(steep.mul(u.airSteep)).mul(calmer)
  const openBase = mix(float(0.012), float(0.045), smoothstep(60, 420, d))
  const eyeBase = mix(float(0.0012), float(0.003), cl.swell).add(mix(float(0.0045), openBase, cl.open).mul(smoothstep(0.02, 0.3, footprint)))
  // 눈높이의 만과 외해에서는 바람결이 옅다. 세게 두면 높은 곳에서 본 만이 가로 줄무늬가 된다
  const streaky = mix(float(1), cl.ocean.mul(0.5), u.eyeLevel)
  const gusty = mix(cl.gust.mul(0.3).add(0.85), cl.gust.mul(1.1).add(0.45), streaky)
  const base = mix(airBase, eyeBase, u.eyeLevel).mul(gusty)
  const lostAll = lost(s1, wS, kS)
    .add(lost(s2, wS.mul(0.8), kS))
    .add(lost(m1, wM, kM))
    .add(lost(m2, wM.mul(0.6), kM))
    .add(lost(l1, wL, kL))
    .add(lost(l2, wL.mul(0.8), kL))
    .toVar()
  /** 화소 안에서 사라진 물결의 기울기 분산(두 축의 합) */
  const variance = base.add(lostAll).toVar('seaVariance')
  // 해의 반짝임에는 내려다볼수록 키운 몫(airSteep)을 넣지 않는다. 그 몫은 하늘 반사의 밝기를 원본 렌더에 맞춘 연출값이라,
  // 해에까지 쓰면 반짝임이 해 쪽 바다 전체로 퍼져 흰 판이 된다
  const sunVariance = mix(u.glintVariance.mul(calmer), eyeBase, u.eyeLevel).mul(gusty).add(lostAll)
  const s2axis = variance.mul(0.5).toVar()

  const sigma = sqrt(s2axis).toVar()
  // 원본의 세 물이 저마다 쓰는 lift: 항만 0.06, 만 0.095(먼 물 +0.115), 외해 0.185. 내려다볼수록 사라진다.
  // 여기서는 보이는 면의 기울기를 따로 계산하므로 만과 외해는 조금만 더해야 원본과 밝기가 맞는다
  const low = stepBl(v.y, 0, 0.3).oneMinus()
  const off = max(smoothstep(90, 420, d), u.tele)
  const harbour = mix(float(0.006), float(0.06), low).mul(cl.gust.mul(0.75).add(0.45))
  const bay = mix(float(0.01), float(0.095), low)
    .mul(cl.gust.mul(0.3).add(0.85))
    .mul(u.bayLift)
    .add(off.mul(mix(float(0.03), float(0.115), low)).mul(u.bayOff))
  const ocean = mix(float(0.04), float(0.185), low)
    .mul(cl.gust.mul(0.6).add(0.72))
    .mul(mix(float(0.1), u.oceanLift, smoothstep(120, 900, dist)))
  const lift = mix(mix(harbour, bay, smoothstep(0.06, 0.3, cl.open)), ocean, cl.ocean)
    .mul(u.eyeLevel)
    // 하늘의 밝기에 맞춘 연출값이다. 밤에도 세우면 물이 다리와 건너편 불빛의 위쪽 하늘만 비춘다
    .mul(world.night.oneMinus())
    .toVar()
  const {
    radiance: reflected,
    transmitted,
    rise,
  } = skyRadiance({
    P,
    v,
    mu,
    slope,
    sigma,
    facing: sqrt(sunVariance.mul(0.26)),
    seed,
    lift,
    flat,
    dist,
    mirror,
    environment: m.environment,
    grade: u.sky,
    blur: u.blur,
    columns: u.nightColumns,
    scatter: u.mirrorScatter,
    lights: texture(m.lights),
    pixel: u.pixel,
    bridges: options.bridges,
    // 해가 낮으면 하늘이 이미 붉어 파랑만 던다. 밤에는 그대로 비춘다
    tint: varying(mix(mix(vec3(0.95, 1.05, 0.7), vec3(u.mirrorTint), world.noon), vec3(1), world.night)),
  })
  const ocean01 = cl.ocean.toVar('oceanWeight')
  const airGain = mix(float(1), u.airMirror, smoothstep(350, 2600, dist)).mul(mix(float(1), u.airGain, smoothstep(0.1, 0.34, v.y)))
  const eyeGain = mix(float(1), mix(float(0.66), float(0.95), smoothstep(250, 3000, dist)), ocean01)
  const gain = mix(airGain, eyeGain, u.eyeLevel)

  // ---------- 물빛
  const sat = texture(m.sat, uv)
  const n0 = maps.noise.sample(p.mul(0.004 / 4)).x
  const n1 = maps.noise.sample(p.mul(0.03 / 4)).y
  const wide = n1.sub(0.5).mul(60).add(n0.sub(0.5).mul(60))
  // 물빛(해가 비춘 물속이 되비추는 빛 / 받은 빛). 맑은 낮 사진의 바다는 어디서 찍어도 화면 값 (35~75, 85~111, 117~132) 안에 든다.
  // 하늘 반사를 빼고 남는 몫을 거꾸로 구해 정했다(docs/web/v2/work_sea.md 3절): 만과 항 안쪽은 탁한 청록, 다리 밖 난바다는 짙은 남색.
  // 어디가 탁한지는 위성 바다색의 밝기가 알려 준다. 높이에 따라 다른 색을 쓰던 것을 하나로 합쳐, 오르내릴 때 물빛이 바뀌지 않는다
  const murk = smoothstep(0.04, 0.16, lum(sat.rgb)).mul(cl.on)
  let body: N = mix(vec3(0.016, 0.027, 0.047), mix(vec3(0.034, 0.05, 0.056), sat.rgb.mul(0.3), 0.25), murk)
    .mul(n0.mul(0.3).add(0.85))
    .mul(n1.mul(0.16).add(0.92))
  // 너울이 들지 않는 좁은 물길과 부두 사이는 뻘이 떠 있어 탁한 청록이다. 위성 그림은 20m 칸이라 이런 곳의 색을 알려 주지 못한다
  const inner = stepBl(shore.y, 0.3, 0.08)
    .mul(stepBl(far, 420, 120))
    .mul(cl.on)
  body = mix(body, vec3(0.062, 0.104, 0.09).mul(n1.mul(0.3).add(0.85)), inner.mul(0.85))
  // 해변의 얕은 물은 모래가 비쳐 밝은 청록이고, 물가 20m는 모래빛이 섞인다
  body = mix(
    body,
    vec3(0.045, 0.08, 0.082),
    stepBl(d.add(wide.mul(0.5)), 150, 30)
      .mul(beach)
      .mul(0.8),
  )
  body = mix(
    body,
    vec3(0.085, 0.1, 0.085),
    stepBl(d.add(n1.sub(0.5).mul(8)), 22, 1)
      .mul(beach)
      .mul(0.85),
  )
  // 바위와 안벽에 붙은 물도 조금 밝고 푸르다
  body = mix(
    body,
    vec3(0.04, 0.066, 0.07),
    stepBl(d.add(n1.sub(0.5).mul(10)), 40, 2)
      .mul(beach.oneMinus())
      .mul(cl.on)
      .mul(0.6),
  )

  const skyUp = varying(vec3(world.hazeSky).div(vec3(0.66, 0.84, 1)))
  const sunBeam = varying(
    vec3(world.hazeSun)
      .mul(4 * Math.PI)
      .div(vec3(0.66, 0.84, 1))
      .mul(world.sunUp),
  )
  // 낮에는 도시의 다른 물체처럼(bakedSun) 지금 시간대의 그늘 천장을 읽는다(늦은 오후, 한낮, 오후).
  // 밤의 달빛은 전처럼 한낮의 그늘(shade.g)을 쓴다. 달 방향의 그늘은 굽지 않았고, 17:30의 긴 그늘을 쓰면 달빛이 네모나게 끊긴다
  const sunDir = vec3(world.sunDir)
  /** 해가 낮으면 1, 한낮이면 0 */
  const sunBeamLow = smoothstep(0.2, 0.5, sunDir.y).oneMinus()
  const clear = (at: N): N => {
    const shade = maps.shade.sample(at)
    const ceiling = mix(farCeiling(shade), shade.y.mul(shade.y).mul(300), world.night)
    return smoothstep(0.4, 8, ceiling).oneMinus()
  }
  // 두 번만 읽고 읽는 자리를 화소마다 흩어 시간 누적에 맡긴다. 누적이 없을 수 있는 낮은 단계에서는 풀지 않는다
  const spreadOut = normalize(vec2(sunDir.z.negate(), sunDir.x).add(vec2(1e-5, 0))).mul(sunBeamLow.mul(world.night.oneMinus()).mul(SHADE_EDGE))
  const beside = (k: N): N => cityUv(vec3(p.x.add(spreadOut.x.mul(k)), 0, p.y.add(spreadOut.y.mul(k))))
  const open =
    device.tier === 0
      ? clear(beside(seed.sub(1)))
          .add(clear(beside(seed)))
          .mul(0.5)
      : clear(uv)
  // 다리의 그늘은 구운 그늘 천장에 없어 따로 구웠다(scripts/web/bake_waves.py shadow). 그늘 천장과 같은 무게로 시간대를 고르고,
  // 밤의 달빛은 그늘 천장처럼 한낮의 것을 쓴다
  const pick = vec3(world.ceiling).toVar()
  // 시간대를 옮기는 동안에는 무게의 합이 1보다 작다. 남는 몫은 그늘이 없는 것으로 친다
  const bridge = mix(
    vec3(shore.a, sat.a, ctrl.a)
      .dot(pick)
      .add(pick.dot(vec3(1)).oneMinus()),
    sat.a,
    world.night,
  )
  // 구름 그늘은 화소에서 읽는다. 먼 고리의 정점은 수 km 간격이라 정점에서 읽으면 구름 모양이 남지 않는다
  const lit = mix(float(1), open.mul(bridge), cl.on)
    .mul(mix(float(1), cloudShade(P), u.cloudShade))
    .toVar('seaLit')
  const irradiance = skyUp
    .mul(1.25)
    .add(sunBeam.mul(max(sunDir.y, 0)).mul(lit).div(Math.PI))
    .toVar()
  const upwelling = body
    .mul(irradiance)
    .mul(u.body)
    .mul(
      u.bodyLow
        .mul(smoothstep(0.5, 0.77, sunDir.y).oneMinus())
        .mul(world.night.oneMinus())
        .add(1),
    )

  // ---------- 해의 반짝임: 해를 비추는 기울기를 가진 면이 화소 안에 얼마나 있는지
  const half = normalize(v.add(sunDir)).toVar()
  const need = half.xz.div(max(half.y, 0.05)).negate()
  const miss = need.sub(slope)
  // 실제 물결의 기울기는 정규분포보다 꼬리가 길어 반짝임이 더 넓고 옅게 퍼진다(원본 renders/tile/gw_n5.png에 맞춤)
  // 낮은 달의 길은 수평선까지 너비가 같아 네모난 판으로 보인다. 밤에는 폭을 좁히고 먼 끝을 옅게 해 길로 읽히게 한다
  const spreadSun = sunVariance
    .mul(u.glintSpread)
    .add(mix(float(0.012), float(0.002), u.eyeLevel))
    .mul(world.night.mul(-0.55).add(1))
  // 실제 물결의 기울기는 정규분포보다 꼬리가 길다. 넓은 분포를 조금 섞어 해의 길 바깥에도 드문 점이 남게 한다
  const bell = (s: N): N => exp(miss.dot(miss).div(s).mul(-0.5)).div(s.mul(2 * Math.PI))
  const density = mix(bell(spreadSun), bell(spreadSun.mul(5)), u.glintTail)
  const cosHalf = saturate(dot(half, v))
  const glintF = float(0.02).add(float(0.98).mul(pow(cosHalf.oneMinus(), 5)))
  // 스치는 각에서는 물결이 서로를 가려 한없이 밝아지지 않는다
  const perFacet = sunBeam
    .mul(glintF)
    .div(
      max(half.y.pow(4), 0.05)
        .mul(4)
        .mul(max(v.y, sigma.mul(1.3))),
    )
    .mul(lit)
    .mul(smoothstep(2500, 9000, dist).mul(world.night).mul(-0.85).add(1))
    // 달빛 길은 해와 따로 맞춘 값(moonGain)을 쓴다
    .mul(mix(u.glintGain, float(1), world.night))
    .mul(mix(float(1), u.moonGain, world.night))
    .toVar()
  const even = perFacet.mul(density).toVar()
  // 고른 성분에는 상한을 둔다. 해가 낮으면 식의 값이 화면의 흰색을 몇 배 넘어 해 쪽 바다가 결 없는 흰 판이 된다.
  // 상한 아래에서 점으로 나누면 평균은 흰색 아래에 머물고 봉우리만 흰색을 넘는다
  const top = max(max(even.x, even.y), even.z)
  const cap = mix(u.glintCap, float(MOON_CAP), world.night).div(world.exposure)
  // 상한에 닿은 자리는 물결의 기울기가 지워져 점이 고르게 깔린다. 해를 비추는 쪽으로 기운 물마루와 바람이 센 띠에 더 몰아준다(평균은 1에 가깝다)
  const facing = dot(slope, need.div(max(need.length(), 0.02))).mul(7)
  const clump = mix(
    float(1),
    saturate(facing.mul(0.5).add(0.5))
      .mul(1.4)
      .add(0.3)
      .mul(stepBl(cl.gust, 0.1, 0.9).mul(0.8).add(0.6)),
    u.glintClump,
  )
  const held = cap
    .mul(exp(top.div(cap).negate()).oneMinus())
    .mul(clump)
    .toVar()
  const capped = even.mul(held.div(max(top, 1e-7)))
  const glitter = options.glint
    ? capped.mul(
        mix(
          float(1),
          glintCells({
            p,
            footprint,
            down: v.y,
            flat,
            mean: held,
            lone: max(max(perFacet.x, perFacet.y), perFacet.z).div(u.glintFacets),
            peak: u.glintPeak.mul(mix(float(1), u.glintNight, world.night)).div(world.exposure),
            t: u.t,
          }),
          u.glintDots.mul(world.night.mul(-0.5).add(1)),
        ),
      )
    : capped

  const foam = shoreFoam({ p, d, beach, swell: cl.open, on: cl.on, t: u.t, n0, n1, footprint, high: u.eyeColor.oneMinus(), surf: u.surf })
  // 밤에만 가로등 지도를 읽는다
  const ground = Fn(() => {
    const at = vec3(P).toVar()
    const e = vec3(0).toVar()
    If(world.night.greaterThan(0.01), () => {
      e.assign(lampLight(at))
    })
    return e
  })()
  // 거품은 흰 물체라 그늘에서 하늘빛의 색을 그대로 띤다. 보이는 하늘의 평균은 짙은 파랑이라 늦은 오후의 그늘진 파도가 형광 파랑이 된다.
  // 밝기는 그대로 두고 색만 도시의 그늘이 받는 하늘빛(fillSky)을 쓴다
  const foamSky = varying(vec3(world.fillSky).mul(lum(skyUp).div(lum(vec3(world.fillSky)).max(1e-9))))
  // 등불의 빛 웅덩이는 바닥 높이에서 구운 값이라 수면의 거품에 그대로 주면 다리 받침 둘레가 등처럼 빛난다
  const white = vec3(0.74, 0.77, 0.77)
    .mul(foam.shade)
    .mul(
      foamSky
        .mul(1.25)
        .add(sunBeam.mul(max(sunDir.y, 0)).mul(lit).div(Math.PI))
        .mul(0.92)
        .add(ground.mul(0.35)),
    )
  // 산과 시가지를 마주 보는 물은 지평선 쪽의 희고 따뜻한 하늘을 덜 비춘다. 항공 물의 거친 면은 여러 방위를 섞어 비추므로
  // 한 방위의 윤곽만으로는 모자라, 구워 둔 "낮은 하늘이 열린 정도"를 함께 쓴다. 낮은 해 쪽의 물도 원본이 더 어둡다.
  // 두 값의 세기는 원본 항공 렌더 여덟 장의 바다 화소에 맞춘 것이다
  const openness = mix(float(1), maps.horizon.sample(uv).r, cl.on.mul(smoothstep(0, 0.06, rise)))
  const sunSide = smoothstep(-0.6, 0.1, dot(flat.negate(), vec2(world.sunDir.x, world.sunDir.z))).mul(sunBeamLow)
  const enclosed = pow(vec3(max(openness, 0.8)), vec3(1.7, 1.25, 1.15).mul(u.airShelter)).mul(sunSide.mul(u.airSunSide).oneMinus())
  const water = upwelling
    .mul(mix(transmitted, float(1), u.bodyThrough))
    .add(reflected.mul(gain).mul(mix(enclosed, vec3(1), u.eyeLevel.mul(u.tele.oneMinus()))))
    .add(glitter)
  mat.colorNode = vec4(mix(water, white, foam.amount), 1)
  // 해안선 자료로는 바다인데 지면이 수면보다 높은 자리는 바다 밑 색(검정)이라 드러나면 안 된다. 그런 곳까지는 늘 물로 덮는다
  mat.maskNode = d.greaterThan(foam.edge).or(far.greaterThan(0.4))

  // 판이 카메라를 따라다니므로 물체의 이동이 아니라 세계 좌표가 제자리에 있다고 보고 화면 이동량을 구한다
  const cur = u.viewProjection.mul(vec4(P, 1))
  const prev = u.previousViewProjection.mul(vec4(P, 1))
  mat.mrtNode = mrt({ velocity: cur.xy.div(cur.w).sub(prev.xy.div(prev.w)) })
  return mat
}

/** 흔들림 없는 시점 x 투영 행렬을 만든다(시간 누적 안티에일리어싱은 매 프레임 투영을 조금씩 흔든다). */
export const steadyViewProjection = (() => {
  const c = new PerspectiveCamera()
  return (camera: PerspectiveCamera, out: Matrix4) => {
    c.fov = camera.fov
    c.aspect = camera.aspect
    c.near = camera.near
    c.far = camera.far
    c.updateProjectionMatrix()
    return out.multiplyMatrices(c.projectionMatrix, camera.matrixWorldInverse)
  }
})()
