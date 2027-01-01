import { Color, DoubleSide, MeshBasicNodeMaterial, Matrix4, PerspectiveCamera, Vector2, type Texture } from 'three/webgpu'
import { stepBl } from '../../../shared/tsl/math'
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
import { cloudShade } from '../../../shared/tsl/clouds'
import { nightFill } from '../../../shared/tsl/lamps'
import { areaUv, lampLight, maps, world } from '../../../shared/tsl/world'
import type { Mirror } from './mirror'
import { SHORE, shoreDistance } from './shore-distance'
import { shoreFoam } from './shore-foam'
import { skyRadiance } from './sky-reflection'
import { SIZE } from './wave-bake'
import type { WaveField } from './wave-field'

const SEA_GAIN = 6

/** 하늘 연출색은 look 기능이 world에 내놓으면 그것을 쓴다. 없으면 변화 없음(1) */
const skyGrade = () => {
  const shared = world as unknown as Partial<Record<'skyLow' | 'skyMid' | 'skyHigh' | 'skyTint', { value: Color }>>
  const one = () => uniform(new Color(1, 1, 1))
  return { low: shared.skyLow ?? one(), mid: shared.skyMid ?? one(), high: shared.skyHigh ?? one(), tint: shared.skyTint ?? one() }
}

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
  /** 물결이 실제로 솟는 정도 */
  relief: uniform(1),
  viewProjection: uniform(new Matrix4()),
  previousViewProjection: uniform(new Matrix4()),
  /** 화소 하나가 차지하는 각(rad) */
  pixel: uniform(0.001),
  /** 항공 시점의 물결: 세기(0~1, 너울 대신 쓴다)와 화소보다 작은 물결의 기울기 분산 */
  airSwell: uniform(0.32),
  airVariance: uniform(0.006),
  /** 내려다볼수록 커지는 몫. 원본의 요철은 스치는 각에서 눌려 있다 */
  airSteep: uniform(0.3),
  /** 스치는 각의 반사를 줄이는 정도. 원본이 먼 물의 굴절률을 낮춘 것에 해당한다 */
  airMirror: uniform(0.78),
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
  /** 만의 물빛 */
  bayBody: uniform(1.55),
  oceanBody: uniform(1.6),
  /** 만의 너울 */
  baySwell: uniform(0.4),
  /** 망원으로 내려다보면 1 */
  tele: uniform(0),
  /** 항공 시점에서 해의 넓은 번짐 */
  airGlint: uniform(0.85),
  /** 내려다볼 때 반사의 세기 */
  airGain: uniform(0.95),
  /** 화소가 0.2~3m인 거리에서 보이는 거친 결의 세기 */
  chop: uniform(0.15),
  chopEye: uniform(0.6),
  /** 둘러싸인 만이 어두워지는 정도 */
  airShelter: uniform(1),
  /** 낮은 해 쪽의 물이 어두워지는 정도 */
  airSunSide: uniform(0.3),
  blur: uniform(0.6),
})
export type SeaUniforms = ReturnType<typeof createSeaUniforms>

export interface SeaMaps {
  /** global/sea_ctrl.webp: 너울이 드는 정도, 해변, 잔잔함 */
  ctrl: Texture
  /** global/sea_sat.webp: 위성 바다색 */
  sat: Texture
  /** sea/shore.webp: 물가까지 부호 있는 거리(shoreDistance가 푼다) */
  shore: Texture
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
export const createSeaMaterial = (waves: WaveField, mirror: Mirror, m: SeaMaps, u: SeaUniforms) => {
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
  const climate = (p: N, uv: N, ctrl: N) => {
    const on = inside(uv)
    const swell = mix(float(1), smoothstep(0.24, 0.8, ctrl.x), on)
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
      ocean: mix(float(1), smoothstep(0.72, 0.86, ctrl.x), on).mul(u.tele.oneMinus()),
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
      medium: mix(float(0.12), float(1.35), c.swell).mul(g.mul(0.75).add(0.55)).mul(k).mul(wave),
      // 원본의 항공 바다에는 긴 물결이 거의 없다. 높은 곳에서 보면 긴 물결일수록 빗금무늬로 되풀이가 드러난다
      large: mix(float(0.06), float(0.8), c.swell)
        .add(smoothstep(0.88, 1, c.swell).mul(1.4))
        .mul(k)
        .mul(swell)
        .mul(mix(float(0.35), float(1), u.eyeLevel)),
    }
  }

  // ---------- 정점: 판을 카메라 아래에 놓고, 눈높이에서는 물결 높이만큼 들어 올린다
  const g = positionGeometry
  const ring = attribute('ring', 'float')
  const local = vec2(g.x.mul(u.yaw.y).sub(g.z.mul(u.yaw.x)), g.x.mul(u.yaw.x).add(g.z.mul(u.yaw.y))).mul(mix(float(1), u.spread, ring))
  const xz = local.add(u.eye).toVar()
  const vUv = areaUv(vec3(xz.x, 0, xz.y))
  const vCtrl = texture(m.ctrl, vUv).level(0)
  const vShore = texture(m.shore, vUv).level(0)
  const vd = mix(float(SHORE.hi), shoreDistance(vShore.x), inside(vUv)).toVar()
  const va = amplitudes(climate(xz, vUv, vCtrl), vd)
  const reach = local.length()
  // 격자 간격보다 짧은 물결은 밉으로 걸러 정점이 물결 사이를 미끄러질 때 출렁이지 않게 한다
  const lod = (period: number) => log2(max(reach.mul(mix(float(0.024), float(0.05), smoothstep(80, 110, reach))).mul(SIZE / period), 1))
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
  // 깊이를 먼저 그리는 화질에서는 화면 가림이 불투명한 재질마다 그림 하나를 더 읽게 한다. 바다는 표본기 16개를 이미 다 써서 하나만 늘어도 그려지지 않는다
  ;(mat as unknown as { setupAmbientOcclusion(): void }).setupAmbientOcclusion = () => {}
  mat.name = 'sea'
  mat.side = DoubleSide
  mat.positionNode = vec3(xz.x, level(xz).add(height).add(climb).add(0.03), xz.y)

  // ---------- 화소
  const P = positionWorld
  const p = P.xz
  const uv = areaUv(P)
  const ctrl = texture(m.ctrl, uv)
  const shore = texture(m.shore, uv)
  const cl = climate(p, uv, ctrl)
  const beach = ctrl.y.mul(cl.on).toVar('beach')
  const d = mix(float(SHORE.hi), shoreDistance(shore.x), cl.on).toVar('shoreDistance')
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
    u.eyeLevel.mul(u.tele.oneMinus()),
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
  const airBase = u.airVariance.add(steep.mul(u.airSteep)).mul(mix(float(1), float(0.45), cl.calm))
  const openBase = mix(float(0.012), float(0.045), smoothstep(60, 420, d))
  const eyeBase = mix(float(0.0012), float(0.003), cl.swell).add(mix(float(0.0045), openBase, cl.open).mul(smoothstep(0.02, 0.3, footprint)))
  // 눈높이의 만과 외해에서는 바람결이 옅다. 세게 두면 높은 곳에서 본 만이 가로 줄무늬가 된다
  const streaky = mix(float(1), cl.ocean.mul(0.5), u.eyeLevel)
  const base = mix(airBase, eyeBase, u.eyeLevel).mul(mix(cl.gust.mul(0.3).add(0.85), cl.gust.mul(1.1).add(0.45), streaky))
  /** 화소 안에서 사라진 물결의 기울기 분산(두 축의 합) */
  const variance = base
    .add(lost(s1, wS, kS))
    .add(lost(s2, wS.mul(0.8), kS))
    .add(lost(m1, wM, kM))
    .add(lost(m2, wM.mul(0.6), kM))
    .add(lost(l1, wL, kL))
    .add(lost(l2, wL.mul(0.8), kL))
    .toVar('seaVariance')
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
  } = skyRadiance({ P, v, mu, slope, sigma, seed, lift, flat, dist, mirror, environment: m.environment, grade: u.sky, blur: u.blur })
  const ocean01 = cl.ocean.toVar('oceanWeight')
  const airGain = mix(float(1), u.airMirror, smoothstep(350, 2600, dist)).mul(mix(float(1), u.airGain, smoothstep(0.1, 0.34, v.y)))
  const eyeGain = mix(float(1), mix(float(0.66), float(0.95), smoothstep(250, 3000, dist)), ocean01)
  const gain = mix(airGain, eyeGain, u.eyeLevel)

  // ---------- 물빛
  const n0 = maps.noise.sample(p.mul(0.004 / 4)).x
  const n1 = maps.noise.sample(p.mul(0.03 / 4)).y
  const wide = n1.sub(0.5).mul(60).add(n0.sub(0.5).mul(60))
  // 높은 곳에서는 범위의 끝이 물빛의 경계선으로 보인다. 물빛만은 수백 m에 걸쳐 잇는다
  const border = max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5)))
  let air: N = mix(vec3(0.0045, 0.0125, 0.0165), texture(m.sat, uv).rgb.div(SEA_GAIN), smoothstep(0.3, 0.5, border).oneMinus())
    .mul(vec3(1.7, 1.85, 1.75))
    .mul(n0.mul(0.56).add(0.72))
    .mul(n1.mul(0.2).add(0.9))
  air = mix(air, vec3(0.021, 0.054, 0.056), stepBl(d.add(wide), 230, 20).mul(beach).mul(0.62))
  air = mix(
    air,
    vec3(0.06, 0.098, 0.078),
    stepBl(d.add(n1.sub(0.5).mul(20)), 75, 4)
      .mul(beach)
      .mul(0.85),
  )
  air = mix(
    air,
    vec3(0.15, 0.128, 0.086),
    stepBl(d.add(n1.sub(0.5).mul(8)), 20, 1)
      .mul(beach)
      .mul(0.85),
  )
  air = mix(air, air.mul(vec3(0.42, 0.68, 0.98)), stepBl(d, 60, 260).mul(0.9).add(0.1))
  let eyeBody: N = mix(
    mix(vec3(0.016, 0.046, 0.056), vec3(0.021, 0.056, 0.066), n0),
    mix(vec3(0.01, 0.05, 0.1), vec3(0.014, 0.062, 0.116), n0),
    smoothstep(0.06, 0.3, cl.open),
  ).mul(mix(float(1), u.bayBody, smoothstep(0.06, 0.3, cl.open)))
  eyeBody = mix(
    eyeBody,
    mix(vec3(0.007, 0.046, 0.072), vec3(0.011, 0.061, 0.09), n0).mul(mix(u.oceanBody, float(0.8), smoothstep(0.06, 0.3, v.y))),
    ocean01,
  ).mul(n1.mul(0.3).add(0.85))
  eyeBody = mix(
    eyeBody,
    vec3(0.045, 0.12, 0.118),
    stepBl(d.add(n1.sub(0.5).mul(24)), 75, 8)
      .mul(mix(float(0.45), float(1), beach))
      .mul(cl.open.mul(2).min(1))
      .mul(u.tele.mul(-0.8).add(1)),
  )
  eyeBody = mix(eyeBody, vec3(0.15, 0.15, 0.11), stepBl(d.add(n1.sub(0.5).mul(6)), 14, 0).mul(beach))

  const skyUp = varying(vec3(world.hazeSky).div(vec3(0.66, 0.84, 1)))
  const sunBeam = varying(
    vec3(world.hazeSun)
      .mul(4 * Math.PI)
      .div(vec3(0.66, 0.84, 1))
      .mul(world.sunUp),
  )
  const shade = maps.shade.sample(uv)
  // 밤의 달빛은 도시의 다른 물체처럼(bakedSun) 한낮의 그늘을 쓴다. 17:30의 긴 그늘을 쓰면 달빛이 네모나게 끊긴다
  const ceiling = mix(shade.x, shade.y, world.highSun)
  const underCloud = cloudShade(maps.noise, P, vec3(world.sunDir)).toVar('seaCloud')
  const lit = mix(float(1), smoothstep(0.2, 3, ceiling.mul(ceiling).mul(300)).oneMinus(), cl.on)
    .mul(underCloud)
    .toVar('seaLit')
  const sunDir = vec3(world.sunDir)
  /** 해가 낮으면 1, 한낮이면 0 */
  const sunBeamLow = smoothstep(0.2, 0.5, sunDir.y).oneMinus()
  const irradiance = skyUp
    .mul(1.25)
    .add(sunBeam.mul(max(sunDir.y, 0)).mul(lit).div(Math.PI))
    .toVar()
  const upwelling = mix(
    air.mul(irradiance.mul(0.3)).add(air.mul(0.13).mul(world.daylight)),
    eyeBody.mul(irradiance).mul(0.88),
    mix(u.eyeColor, u.eyeLevel, ocean01),
  )

  // ---------- 해의 반짝임: 해를 비추는 기울기를 가진 면이 화소 안에 얼마나 있는지
  const half = normalize(v.add(sunDir)).toVar()
  const need = half.xz.div(max(half.y, 0.05)).negate()
  const miss = need.sub(slope)
  // 실제 물결의 기울기는 정규분포보다 꼬리가 길어 반짝임이 더 넓고 옅게 퍼진다(원본 renders/tile/gw_n5.png에 맞춤)
  // 낮은 달의 길은 수평선까지 너비가 같아 네모난 판으로 보인다. 밤에는 폭을 좁히고 먼 끝을 옅게 해 길로 읽히게 한다
  const spreadSun = s2axis
    .mul(2.4)
    .add(mix(float(0.012), float(0.002), u.eyeLevel))
    .mul(world.night.mul(-0.55).add(1))
  const density = exp(miss.dot(miss).div(spreadSun).mul(-0.5)).div(spreadSun.mul(2 * Math.PI))
  // 높은 곳에서 본 반짝임은 고른 빛 번짐이 아니라 드문드문 튀는 점이다(원본 gw_a의 왼쪽 아래)
  const sparkle = stepBl(maps.noise.sample(p.add(vec2(u.t.mul(0.31), u.t.mul(-0.23))).mul(1.25 / 32)).w, 0.68, 0.84)
    .mul(5)
    .add(0.12)
  const cosHalf = saturate(dot(half, v))
  const glintF = float(0.02).add(float(0.98).mul(pow(cosHalf.oneMinus(), 5)))
  // 스치는 각에서는 물결이 서로를 가려 한없이 밝아지지 않는다
  const glitter = sunBeam
    .mul(density)
    .mul(glintF)
    .div(
      max(half.y.pow(4), 0.05)
        .mul(4)
        .mul(max(v.y, sigma.mul(1.3))),
    )
    .mul(lit)
    .mul(smoothstep(2500, 9000, dist).mul(world.night).mul(-0.85).add(1))
    .mul(0.7)
    .mul(mix(mix(sparkle, float(u.airGlint), smoothstep(0.5, 1.3, footprint)), float(1), u.eyeLevel))

  const foam = shoreFoam({ p, d, beach, swell: cl.open, on: cl.on, t: u.t, n0, n1, footprint, high: u.eyeColor.oneMinus() })
  // 밤에만 가로등 지도를 읽는다
  const ground = Fn(() => {
    const at = vec3(P).toVar()
    const e = vec3(0).toVar()
    If(world.night.greaterThan(0.01), () => {
      // 거품은 모래처럼 달빛을 다 받는다. 물의 햇빛(irradiance)은 밤의 달기둥을 줄이려고 달빛을 몇 분의 일로 낮춰 두었다
      const moon = vec3(world.sunLight).mul(max(sunDir.y, 0)).mul(lit).mul(world.sunUp).div(Math.PI)
      e.assign(
        lampLight(at)
          .add(moon)
          .add(nightFill(shade.b.mul(1.4), false)),
      )
    })
    return e
  })()
  const white = vec3(0.74, 0.77, 0.77).mul(foam.shade).mul(irradiance.mul(0.92).add(ground))
  // 산과 시가지를 마주 보는 물은 지평선 쪽의 희고 따뜻한 하늘을 덜 비춘다. 항공 물의 거친 면은 여러 방위를 섞어 비추므로
  // 한 방위의 윤곽만으로는 모자라, 구워 둔 "낮은 하늘이 열린 정도"를 함께 쓴다. 낮은 해 쪽의 물도 원본이 더 어둡다.
  // 두 값의 세기는 원본 항공 렌더 여덟 장의 바다 화소에 맞춘 것이다
  const openness = mix(float(1), shade.a, cl.on.mul(smoothstep(0, 0.06, rise)))
  const sunSide = smoothstep(-0.6, 0.1, dot(flat.negate(), vec2(world.sunDir.x, world.sunDir.z))).mul(sunBeamLow)
  const enclosed = pow(vec3(max(openness, 0.8)), vec3(1.7, 1.25, 1.15).mul(u.airShelter)).mul(sunSide.mul(u.airSunSide).oneMinus())
  // 물에 진 구름 그늘은 물속에서 올라오는 빛에만 걸면 거의 보이지 않는다. 볕을 받은 공기와 잔물결의 빛도 함께 가려지는 몫을 더 준다
  const dulled = mix(float(1), underCloud, mix(float(0.34), float(0.2), u.eyeLevel).mul(world.sunUp).mul(world.night.oneMinus()))
  const water = upwelling
    .mul(transmitted)
    .add(reflected.mul(gain).mul(mix(enclosed, vec3(1), u.eyeLevel.mul(u.tele.oneMinus()))))
    .mul(dulled)
    .add(glitter)
  mat.colorNode = vec4(mix(water, white, foam.amount), 1)
  // 해변에서는 물이 닿은 끝보다 뭍 쪽을 그리지 않는다. 물가 그림은 그려지는 땅에서 재어 1m 안에서 맞는다
  mat.maskNode = d.greaterThan(foam.edge)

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
