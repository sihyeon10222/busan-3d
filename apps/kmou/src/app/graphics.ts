import type { CloudQuality } from '../features/look'

/** 보는 사람이 고르는 그래픽 단계. 위에서 아래로 무거워진다. */
export type Preset = 'low' | 'medium' | 'high' | 'ultra'

export interface Graphics {
  /** 화면 배율의 상한 */
  ratio: number
  /** 그리는 화소 수의 상한. 4K 창에서 배율 1만으로도 예산을 넘는 것을 막는다 */
  pixels: number
  /** 자세한 형상과 부품이 보이는 거리의 배율 */
  distance: number
  /** 실시간 그림자. near = 가까이 한 단계만, full = 세 단계로 700m까지 */
  shadows: 'off' | 'near' | 'full'
  /** 그림자 가장자리. plain = 고른 폭, soft = 가린 것이 멀수록 넓게 번진다, finest = 표본을 더 쓴다 */
  shadowEdge: 'plain' | 'soft' | 'finest'
  /** 구름을 그려 두는 하늘 그림. 화면이 아니라 이 그림의 크기가 비용을 정한다 */
  clouds: CloudQuality
  /** 구름보다 높이 날 때 화면에 구름을 그리는 걸음 수 */
  deck: number
  /** 나무 사이의 빛줄기를 찾는 걸음 수. 0이면 끈다 */
  beams: number
  /** 물에 비친 그림의 화면에 대한 배율 */
  mirror: number
  ao: boolean
  bloom: boolean
  /** 그늘을 열고 밝은 벽을 누르는 지역 노출 */
  tone: boolean
  /** 시간 누적이 흐린 만큼 되살리는 선명함(0~1)과 필름 알갱이(화면 값), 렌즈 가장자리의 색 어긋남(화면 너비의 몫) */
  sharpen: number
  grain: number
  fringe: number
  /** 시간 누적 안티에일리어싱 */
  traa: boolean
  /** 그림을 작은 판으로 받는다. 받는 양과 GPU 메모리가 준다 */
  smallTextures: boolean
  /** 풀과 낙엽의 양. 0이면 심지 않고, 1이 높음의 양이다 */
  grass: number
  /**
   * 화면 전역 조명. 절반 해상도에서는 벽에 잡음이 끼고 온 해상도는 무거워 기본으로는 끈다(주소의 gi=1로 켠다).
   * 간접광은 구워 둔 빛이 맡는다.
   */
  gi: boolean
  /** 화면 반사. 켜면 장면을 두 번 그린다(깊이 먼저) */
  reflections: boolean
  /** 실시간 점광을 화면 칸마다 골라 계산한다. 실내등은 구운 빛이 맡으므로 지금은 어느 단계도 켜지 않는다(주소의 lights=1) */
  manyLights: boolean
  /** 유리에 비친 맞은편을 찾는 걸음 수(features/campus의 reflection). 많을수록 촘촘히 봐서 비친 윤곽이 매끈하다 */
  mirrorSteps: number
  /** 벽의 얼룩과 잔 설비(홈통, 난간)를 받고, 옥상의 설비를 자세히 그린다. 끄면 받는 양이 준다 */
  fittings: boolean
}

export const PRESETS: Record<Preset, Graphics> = {
  low: {
    ratio: 1.5,
    pixels: 1.3e6,
    distance: 0.6,
    shadows: 'near',
    shadowEdge: 'plain',
    clouds: { width: 1536, height: 336, noise: 64, steps: 110, passes: 1, calm: 6e3, rush: 6e4 },
    deck: 16,
    beams: 0,
    mirror: 0.5,
    ao: false,
    bloom: true,
    tone: false,
    sharpen: 0,
    grain: 0,
    fringe: 0,
    traa: false,
    smallTextures: true,
    grass: 0,
    gi: false,
    reflections: false,
    manyLights: false,
    mirrorSteps: 8,
    fittings: false,
  },
  medium: {
    ratio: 1.2,
    pixels: 2.4e6,
    distance: 0.8,
    shadows: 'full',
    shadowEdge: 'plain',
    clouds: { width: 3072, height: 640, noise: 96, steps: 140, passes: 1, calm: 1e4, rush: 1.4e5 },
    deck: 10,
    beams: 0,
    mirror: 0.5,
    ao: true,
    bloom: true,
    tone: true,
    sharpen: 0.5,
    grain: 0,
    fringe: 0,
    traa: true,
    smallTextures: true,
    grass: 0.45,
    gi: false,
    reflections: false,
    manyLights: false,
    mirrorSteps: 18,
    fittings: true,
  },
  high: {
    ratio: 1.5,
    pixels: 3.7e6,
    distance: 1,
    shadows: 'full',
    shadowEdge: 'soft',
    clouds: { width: 4096, height: 896, noise: 128, steps: 200, passes: 2, calm: 6e3, rush: 1.6e5 },
    deck: 14,
    beams: 0,
    mirror: 0.6,
    ao: true,
    bloom: true,
    tone: true,
    sharpen: 0.6,
    grain: 0.0035,
    fringe: 0,
    traa: true,
    smallTextures: false,
    grass: 1,
    gi: false,
    reflections: true,
    manyLights: false,
    mirrorSteps: 24,
    fittings: true,
  },
  ultra: {
    ratio: 2,
    pixels: 5.2e6,
    distance: 1.25,
    shadows: 'full',
    shadowEdge: 'finest',
    clouds: { width: 6144, height: 1280, noise: 128, steps: 240, passes: 3, calm: 1.2e4, rush: 3e5 },
    deck: 18,
    beams: 14,
    mirror: 0.75,
    ao: true,
    bloom: true,
    tone: true,
    sharpen: 0.65,
    grain: 0.0045,
    fringe: 0.0011,
    traa: true,
    smallTextures: false,
    grass: 2,
    gi: false,
    reflections: true,
    manyLights: false,
    mirrorSteps: 32,
    fittings: true,
  },
}

/**
 * 그래픽 단계를 고른다. 주소의 quality 값이 가장 앞서고, 다음이 보는 사람이 저장한 값, 없으면 기기를 보고 고른다.
 * 기준은 최신 기기다: WebGPU가 되는 휴대폰은 중간, 컴퓨터는 높음에서 시작한다. 낮음은 WebGPU가 없는 기기와 가볍게 보려는 사람의 몫이다.
 */
export const readPreset = (params: URLSearchParams, device: { webgpu: boolean; touch: boolean }, saved: string = 'auto'): Preset => {
  const asked = params.get('quality') as Preset | null
  if (asked && asked in PRESETS) return asked
  if (saved in PRESETS) return saved as Preset
  if (!device.webgpu) return 'low'
  return device.touch ? 'medium' : 'high'
}

/**
 * 고르지 않은 사람에게 처음 보이는 단계. 컴퓨터는 가장 높게 연다(사용자가 정함).
 * 휴대폰은 한 단계 아래다. 최고는 GPU 메모리를 1.6GB 넘게 써서 탭이 죽을 수 있다. WebGPU가 없으면 '자동'에 맡긴다.
 */
export const firstPreset = (device: { webgpu: boolean; touch: boolean }): Preset | 'auto' => (!device.webgpu ? 'auto' : device.touch ? 'high' : 'ultra')

export const pixelRatio = (g: Graphics, width: number, height: number, device: number) => Math.min(device, g.ratio, Math.sqrt(g.pixels / (width * height)))

/** 세부 항목의 이름 -> 설정의 칸. 주소 값과 저장된 설정이 같은 이름을 쓴다 */
const OPTION: Record<string, keyof Graphics> = { gi: 'gi', ssr: 'reflections', ao: 'ao', bloom: 'bloom', aa: 'traa', lights: 'manyLights' }

/** 세부 항목으로 단계의 기본값을 덮는다. 저장된 설정(saved) 위에 주소의 값(gi=0, ssr=0, ao=0, bloom=0, aa=0)이 덮인다. */
export const withOverrides = (g: Graphics, params: URLSearchParams, saved: Record<string, boolean> = {}): Graphics => {
  const out = { ...g } as Record<string, unknown>
  for (const [name, key] of Object.entries(OPTION)) {
    if (name in saved) out[key] = saved[name]
    if (params.has(name)) out[key] = params.get(name) !== '0'
  }
  return out as unknown as Graphics
}

/** 설정 화면에 보일 세부 항목의 지금 값 */
export const optionsOf = (g: Graphics): Record<string, boolean> => ({ ssr: g.reflections, ao: g.ao, bloom: g.bloom, aa: g.traa, gi: g.gi })

/**
 * 저장할 세부 항목: 고른 단계의 기본값과 다른 것만 남긴다.
 * 다 저장하면 나중에 단계를 바꿔도 예전 값이 덮어 단계가 아무 일도 하지 않게 된다.
 */
export const changedOptions = (base: Record<string, boolean>, picked: Record<string, boolean>): Record<string, boolean> =>
  Object.fromEntries(Object.entries(picked).filter(([k, v]) => k in base && base[k] !== v))
