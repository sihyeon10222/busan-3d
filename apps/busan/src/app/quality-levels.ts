import type { QualityMode } from '../features/ui'

/**
 * 기기 단계 안에서 오르내리는 화질 한 칸. 화소와 거리만 바뀌고, 무엇을 받고 올릴지는 기기 단계가 정한다(device-tier.ts).
 * ratio와 pixels는 장면을 그리는 해상도다. 버퍼는 기기 단계의 output까지 화면 크기로 두고 시간 누적으로 키운다(features/engine의 fitResolution).
 */
export interface QualityLevel {
  /** 장면을 그리는 화면 배율의 상한 */
  ratio: number
  /** 장면을 그리는 화소 수의 상한. 4K 창에서 배율 1만으로도 예산을 넘는 것을 막는다 */
  pixels: number
  /** 자세한 타일과 부품이 보이는 거리의 배율 */
  distance: number
  ao: boolean
  bloom: boolean
  shadows: boolean
}

/** 고른 적이 없는 사람의 화질. 기기 단계 안에서 가장 좋은 칸에 묶어 두고, 느려도 낮추지 않는다(사용자가 정함) */
export const FIRST_MODE: QualityMode = 'high'

/** 직접 고른 화질이 가리키는 칸. 높음은 맨 위, 낮음은 맨 아래, 보통은 그 가운데다. */
export const levelOf = (mode: Exclude<QualityMode, 'auto'>, count: number) => (mode === 'high' ? 0 : mode === 'low' ? count - 1 : (count - 1) >> 1)

export const pixelRatio = (l: Pick<QualityLevel, 'ratio' | 'pixels'>, width: number, height: number, device: number) =>
  Math.min(device, l.ratio, Math.sqrt(l.pixels / (width * height)))
