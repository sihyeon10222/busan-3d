import type { DeviceProbe } from '../features/engine'
import type { DeviceOptions } from '../shared/lib/device'
import type { QualityLevel } from './quality-levels'

export type Tier = 0 | 1 | 2 | 3
export const LOWEST: Tier = 3

/** 기기 단계 하나가 정하는 것. 시작할 때 한 번 고르고 실행 중에는 바꾸지 않는다. */
export interface TierSpec {
  name: string
  /** 기능들이 읽는 선택지(shared/lib/device.ts). 그림 크기처럼 올린 뒤에는 되돌리기 어려운 것들이다 */
  device: Omit<DeviceOptions, 'tier' | 'limits'>
  /** 이 단계 안의 화질 사다리. 위에서 아래로 가벼워진다 */
  levels: QualityLevel[]
  /** 자동이 오가는 칸 수(앞에서부터). 그림자를 끄고 켜면 모든 재질을 다시 조립하느라 1초 안팎 멈추므로, 그런 칸은 자동에서 뺀다 */
  auto: number
  /** 자동이 시작하는 칸 */
  start: number
  /** 화질을 주소로 고정했을 때(화면 비교 도구) 쓰는 칸 */
  still: number
  /** 시간 누적 안티에일리어싱과 키우기(TAAU). 화면 합성의 구성이라 시작할 때만 정한다 */
  traa: boolean
  /**
   * 그리는 버퍼(화면에 내보내는 그림)의 배율과 화소 수의 상한. 화질 칸은 이 안에서 장면의 해상도만 낮추고 시간 누적으로 키운다.
   * 시간 누적의 기록 두 장(화소당 16바이트)과 번짐이 이 크기라 휴대폰 단계는 가장 좋은 칸의 화소 수에 가깝게 둔다
   */
  output: { ratio: number; pixels: number }
}

const level = (ratio: number, pixels: number, distance: number, on: Partial<Pick<QualityLevel, 'ao' | 'bloom' | 'shadows'>> = {}): QualityLevel => ({
  ratio,
  pixels,
  distance,
  ao: true,
  bloom: true,
  shadows: true,
  ...on,
})

/**
 * 휴대폰 단계가 절반 크기로 올리는 그림. 미리 구운 작은 판(tools/small-data.py)이 있으면 그것을 받고, 없으면 받아서 줄인다.
 * 함께 합쳐 쓰는 그림은 같은 수로 줄여야 한다: 바다의 셋(sea.ts의 withAlpha), 숲의 둘(canopy-material.ts의 tint).
 */
const PHONE_IMAGES = [
  // bounce와 cloud는 빛 갈래가 rooftop·horizon과 한 배열로 쌓는 그림이다. 크기가 다르면 쌓을 수 없어 같은 줄에 둔다
  { match: /^global\/(shade|lamps|rooftop|horizon|bounce|cloud|letters_\d)\.webp$/, shrink: 2 },
  { match: /^global\/detail\.bin$/, shrink: 2 },
  { match: /^vegetation\/(views|leaf|crown)\.webp$/, shrink: 2 },
  { match: /^(global\/sea_ctrl|sea\/(shore|shadow))\.webp$/, shrink: 2 },
  { match: /^(global\/tint|vegetation\/cover)\.webp$/, shrink: 2 },
  // 달리는 차의 창과 등을 가르는 그림(1024x576 x 8층, 25MB). 묶음 파일 안에 있어 받은 뒤에 줄인다
  { match: /^traffic\/models\.bin$/, shrink: 2 },
  // 구역의 잎 그림(서면 2048x2560, 28MB). 색과 덮임을 위아래로 쌓은 한 장이라 함께 준다
  // 태종대의 숲(2048x6144)도 같다. 한도가 4096인 기기에서 한도에 맞춰 줄이면 세로만 나누어떨어지지 않는다
  { match: /^zones\/[^/]+\/(leaves|grove)\.webp$/, shrink: 2 },
]

/**
 * 2차 효과(facade, surface, light)의 값은 docs/web/v2/work_integ.md의 표에 근거를 적었다. 0단계는 모두 켜고,
 * 1단계는 화소마다 그림을 여러 번 읽는 둘(유리의 높이 지도 걸음, 창의 깊이)을 줄이고, 휴대폰 단계는 그 둘과 방을 끈다.
 * 3단계는 새 그림을 받지 않는 쪽으로 모두 끈다. 측광과 되비친 햇빛은 끄면 화면의 밝기가 단계마다 달라져 모든 단계에서 켠다.
 * 바다(sea): 휴대폰 단계는 물결 그림을 한 변 64로 줄이고(GPU 33.6MB → 8.4MB), 3단계는 뒤집힌 카메라의 반사를 그리지 않는다(그리기가 한 차례 준다).
 * 윤슬의 점은 그림을 읽지 않는 정수 난수라 모든 단계에서 켠다.
 *
 * 값의 근거는 docs/web/v2/device.md 4.2와 work_device.md의 측정이다. 타일 거리는 distance x (a 950m, c 5200m).
 * 휴대폰 단계(2, 3)의 값은 실기기에서 맞춘 것이 아니라 이 장비에서 잰 메모리에서 거꾸로 잡은 것이다.
 */
export const TIERS: Record<Tier, TierSpec> = {
  0: {
    name: '데스크톱 상',
    device: {
      images: [],
      ground: { nearSize: 1024, nearLayers: 20, farSize: 256 },
      compress: false,
      facadeShrink: 1,
      zones: { shrink: 1, slope: 1, light: 1, compact: false, forget: 2600, reach: 1 },
      shadow: { cascades: 3, size: 2048 },
      // 메모리가 넉넉한 단계다. 돌아볼 때 먼 숲과 건물이 거칠게 보였다 바뀌지 않게 둘레를 제 단계로 쥔다
      leanTiles: false,
      facade: { wall: true, depth: 1, rooms: true, skyline: 13, roof: true },
      surface: { pattern: true, relief: true, decals: true, grain: true },
      light: { air: true, bounce: true, meter: true, clouds: true, dome: 8192 },
      post: { occlusion: 'ao', reflection: true, sharpen: true, tone: true, movers: true },
      night: { shopHue: true, signBand: true, farCore: true, townFill: true, streaks: true, sheen: true, glints: 1, gloss: true },
      sea: { waves: 128, glint: true, mirror: 0.5 },
      street: { props: 1, walkers: 1, people: true, wires: 2, cars: 1 },
      signs: { layers: 40, relief: true },
      trees: { shape: 1, brush: 1, pits: true },
      turf: 1,
    },
    levels: [
      level(2, 5.2e6, 1.15),
      level(1.5, 3.7e6, 1),
      level(1.2, 2.4e6, 0.8),
      level(0.85, 1.5e6, 0.65),
      level(0.7, 0.9e6, 0.5, { ao: false, bloom: false, shadows: false }),
    ],
    auto: 4,
    start: 0,
    still: 1,
    traa: true,
    output: { ratio: 2, pixels: 6.2e6 },
  },
  1: {
    name: '노트북·내장 그래픽',
    device: {
      images: [],
      ground: { nearSize: 1024, nearLayers: 12, farSize: 256 },
      compress: true,
      facadeShrink: 1,
      zones: { shrink: 1, slope: 1, light: 1, compact: false, forget: 2600, reach: 1 },
      shadow: { cascades: 2, size: 2048 },
      leanTiles: true,
      facade: { wall: true, depth: 2, rooms: true, skyline: 9, roof: true },
      surface: { pattern: true, relief: true, decals: true, grain: true },
      light: { air: true, bounce: true, meter: true, clouds: true, dome: 4096 },
      post: { occlusion: 'none', reflection: false, sharpen: true, tone: true, movers: false },
      night: { shopHue: true, signBand: true, farCore: true, townFill: true, streaks: true, sheen: false, glints: 0.7, gloss: true },
      sea: { waves: 128, glint: true, mirror: 0.5 },
      street: { props: 0.8, walkers: 0.6, people: true, wires: 2, cars: 0.85 },
      signs: { layers: 28, relief: true },
      trees: { shape: 1, brush: 1, pits: true },
      turf: 0.7,
    },
    levels: [
      level(1.5, 2.1e6, 0.8, { ao: false }),
      level(1.25, 1.7e6, 0.65, { ao: false }),
      level(1, 1.3e6, 0.55, { ao: false }),
      level(0.85, 1e6, 0.45, { ao: false }),
      level(0.7, 0.7e6, 0.4, { ao: false, bloom: false, shadows: false }),
    ],
    auto: 4,
    start: 1,
    still: 1,
    traa: true,
    output: { ratio: 2, pixels: 3.2e6 },
  },
  2: {
    name: '휴대폰 상',
    device: {
      images: PHONE_IMAGES,
      // 자세한 타일이 닿는 거리(570m)에서는 많아야 다섯 장이 든다. 3단계(430m)는 네 장이다
      ground: { nearSize: 512, nearLayers: 8, farSize: 128 },
      compress: true,
      facadeShrink: 1,
      zones: { shrink: 2, slope: 2, light: 2, compact: true, forget: 900, reach: 0.6 },
      shadow: { cascades: 1, size: 1024 },
      leanTiles: true,
      facade: { wall: true, depth: 0, rooms: false, skyline: 0, roof: true },
      surface: { pattern: true, relief: true, decals: false, grain: true },
      light: { air: true, bounce: true, meter: true, clouds: true, dome: 2048 },
      post: { occlusion: 'none', reflection: false, sharpen: true, tone: true, movers: false },
      night: { shopHue: true, signBand: true, farCore: true, townFill: true, streaks: true, sheen: false, glints: 0.45, gloss: false },
      sea: { waves: 64, glint: true, mirror: 0.35 },
      street: { props: 0.6, walkers: 0.35, people: false, wires: 1, cars: 0.7 },
      signs: { layers: 20, relief: false },
      trees: { shape: 1, brush: 0.6, pits: true },
      turf: 0,
    },
    // 휴대폰은 화소 수가 원래 적다. 배율 사다리를 쓰면 화소만 지나치게 줄어 화소 상한만 둔다
    levels: [
      level(3, 1.3e6, 0.6, { ao: false }),
      level(3, 1.05e6, 0.5, { ao: false }),
      level(3, 0.8e6, 0.42, { ao: false }),
      level(3, 0.6e6, 0.35, { ao: false }),
    ],
    auto: 4,
    start: 1,
    still: 1,
    traa: true,
    output: { ratio: 3, pixels: 1.7e6 },
  },
  3: {
    name: '휴대폰 기본·WebGL2',
    device: {
      // 둘레 지붕·지평선·되비침은 수십 m로 흐려 구운 값이라 32m 칸으로도 결이 남는다(배열 한 장 15.2MB → 3.8MB)
      images: [{ match: /^global\/(rooftop|horizon|bounce|cloud)\.webp$/, shrink: 4 }, ...PHONE_IMAGES],
      ground: { nearSize: 512, nearLayers: 5, farSize: 128 },
      compress: true,
      facadeShrink: 2,
      // 바닥의 분류 그림이 늘어난 만큼 구역 벽의 기울기 그림을 한 번 더 줄인다(5.1MB → 1.3MB)
      zones: { shrink: 2, slope: 4, light: 2, compact: true, forget: 700, reach: 0.45 },
      shadow: { cascades: 0, size: 0 },
      leanTiles: true,
      facade: { wall: false, depth: 0, rooms: false, skyline: 0, roof: false },
      // 무늬는 셈이라 그림이 늘지 않는다. 끄면 광장과 보도가 갈색 맨땅 한 장으로 보였다. 분류 그림(512² 다섯 층, 5.2MB)만 더 든다
      surface: { pattern: true, relief: false, decals: false, grain: true },
      light: { air: true, bounce: true, meter: true, clouds: false, dome: 0 },
      post: { occlusion: 'none', reflection: false, sharpen: false, tone: true, movers: false },
      // 화소마다 그림을 더 읽는 간판 띠와 되비친 빛, 메모리를 더 쓰는 차의 빛줄기를 끈다. 가게 빛의 색과 먼 심지는 셈이 몇 줄이라 남긴다.
      // 길바닥의 불빛은 그림을 네 번 더 읽는 넓은 윤기(sheen) 대신 비친 줄(glints)만 남긴다. 줄은 화소 셈이 적고 인상을 거의 다 만든다
      night: { shopHue: true, signBand: false, farCore: true, townFill: false, streaks: false, sheen: false, glints: 0.3, gloss: false },
      sea: { waves: 64, glint: true, mirror: 0 },
      // 물건은 끄지만 입간판의 판은 30m 안팎까지 그린다(props/lib/board-reach.ts). 이름이 타일에 구워져 있어 판이 없으면 종이만 떠 있다
      street: { props: 0, walkers: 0, people: false, wires: 1, cars: 0.55 },
      signs: { layers: 14, relief: false },
      trees: { shape: 1, brush: 0.4, pits: false },
      turf: 0,
    },
    levels: [
      level(2, 0.8e6, 0.45, { ao: false, bloom: false, shadows: false }),
      level(2, 0.62e6, 0.38, { ao: false, bloom: false, shadows: false }),
      level(2, 0.48e6, 0.32, { ao: false, bloom: false, shadows: false }),
      level(1.5, 0.36e6, 0.27, { ao: false, bloom: false, shadows: false }),
    ],
    auto: 4,
    start: 1,
    still: 1,
    // 누적을 끄면 화면 그림판이 20MB쯤 줄지만 솔잎의 점묘와 윤슬이 그대로 지글거린다. 켜 둔다
    traa: true,
    output: { ratio: 2, pixels: 0.8e6 },
  },
}

/**
 * 짧은 실측(probe-device.ts의 measureGpu)이 이보다 느리면 한 단계 내린다(ms). 0, 1, 2단계의 문턱이다.
 * 기준은 M4 Pro에서 잰 값(work_device.md)이고 배수는 device.md 3.11의 어림에서 잡았다. 다른 기기에서 잰 값이 아니다.
 */
export const BENCH_LIMIT = [6, 14, 22]

const clampTier = (n: number): Tier => Math.min(LOWEST, Math.max(0, Math.round(n))) as Tier

/** 주소의 ?tier= 값. 없거나 틀리면 null */
export const parseTier = (v: string | null): Tier | null => (v !== null && /^[0-3]$/.test(v) ? (Number(v) as Tier) : null)

/** 가장 좋은 모습으로 여는 기기: WebGPU가 되고 한도가 넉넉한 컴퓨터 */
const strong = (p: DeviceProbe) => p.webgpu && !p.touch && !p.software && p.textureSize >= 8192 && p.arrayLayers > 256

/**
 * 기기 단계를 고른다. 컴퓨터는 메모리와 실측을 보지 않고 맨 위에서 연다(사용자가 정함). 감당하지 못해 장치를 잃으면 다음부터 낮춘다(resolveTier의 cap).
 * 나머지의 차례: 입력과 화면(휴대폰인가) → 메모리 → 그래픽 경로와 한도 → 짧은 실측.
 * 실측은 내리기만 한다. 빠르게 나왔다고 메모리가 넉넉한 것은 아니기 때문이다.
 */
export const pickTier = (p: DeviceProbe): Tier => {
  if (strong(p)) return 0
  const phone = p.touch && p.shortSide < 600
  // 터치 태블릿은 탭 하나가 쓸 수 있는 메모리가 노트북보다 빠듯하다
  let t: number = phone ? 2 : p.touch ? 1 : 0
  if (p.memory !== null) {
    if (p.memory <= 4) t = 3
    else if (p.memory <= 8) t = Math.max(t, phone ? 2 : 1)
  } else if (p.touch) {
    // Safari는 메모리를 알려 주지 않는다. 터치 기기는 한 단계 낮게 시작한다
    t += 1
  }
  // WebGL2로만 열리는 기기는 대체로 느리고 CPU 쪽 부담이 두 배다
  if (!p.webgpu) t = Math.max(t, phone ? 3 : 2)
  // 그림 한 변 4096은 4500짜리 전역 그림을 그대로 올리지 못하는 오래된 기기다
  if (p.textureSize < 8192) t = 3
  else if (p.arrayLayers <= 256) t += 1
  if (p.software) t = 3
  let tier = clampTier(t)
  if (p.benchMs !== null) while (tier < LOWEST && p.benchMs > BENCH_LIMIT[tier]) tier = (tier + 1) as Tier
  return tier
}

/** 장치를 잃은 뒤 다시 열 때의 단계. 같은 단계로 열면 같은 자리에서 다시 죽는다 */
export const lowerTier = (t: Tier): Tier => clampTier(t + 1)

/**
 * 이번에 쓸 단계. forced = 주소의 값, cap = 지난번에 장치를 잃어 적어 둔 하한(같은 기기일 때만).
 */
export const resolveTier = (probe: DeviceProbe, forced: Tier | null, cap: { tier: number; gpu: string } | null): Tier => {
  if (forced !== null) return forced
  const picked = pickTier(probe)
  return cap && cap.gpu === probe.gpu ? clampTier(Math.max(picked, cap.tier)) : picked
}
