import { Color, Vector3 } from 'three/webgpu'
import { uniform } from '../../../shared/tsl/tsl'
import type { TimeKey } from './sky'

type Rgb = [number, number, number]

/** 한 시간대의 현상. 표(AgX)를 지난 뒤 화면 값에 건다 */
interface Print {
  /** 셔터를 누르기 전의 흰빛 맞추기(선형에 곱한다) */
  balance: Rgb
  /** 그늘과 밝은 곳에 곱하는 색 */
  shadow: Rgb
  light: Rgb
  saturation: number
  /** 가운데를 축으로 한 대비 */
  contrast: number
}

/**
 * 시간대마다의 색. 필터가 아니라 좋은 사진의 현상을 흉내 낸 만큼만 움직인다: 늦은 오후는 그늘의 푸른빛을 덜고 볕을 데우고, 해질녘은 그늘에 보랏빛을 조금 남긴다.
 */
const PRINTS: Record<TimeKey, Print> = {
  noon: { balance: [1.015, 0.995, 0.985], shadow: [1, 0.995, 0.985], light: [1.01, 1, 0.985], saturation: 1.06, contrast: 1.14 },
  golden: { balance: [1.05, 0.975, 0.96], shadow: [1.02, 0.985, 0.99], light: [1.03, 0.995, 0.955], saturation: 1.08, contrast: 1.14 },
  dusk: { balance: [1.09, 1, 0.88], shadow: [1.01, 0.985, 1.01], light: [1.02, 1, 0.98], saturation: 1.04, contrast: 1.07 },
  night: { balance: [1.05, 1, 0.92], shadow: [0.99, 0.995, 1.01], light: [1.02, 1, 0.97], saturation: 0.96, contrast: 1.02 },
}

export const film = {
  balance: uniform(new Color(1, 1, 1)),
  shadow: uniform(new Vector3(1, 1, 1)),
  light: uniform(new Vector3(1, 1, 1)),
  saturation: uniform(1),
  contrast: uniform(1),
  /** 필름 알갱이의 세기(화면 값). 0이면 띠를 지우는 만큼만 */
  grain: uniform(0),
}

export const develop = (from: TimeKey, to: TimeKey, k: number) => {
  const [a, b] = [PRINTS[from], PRINTS[to]]
  const m = (x: number, y: number) => x + (y - x) * k
  const three = (x: Rgb, y: Rgb) => [m(x[0], y[0]), m(x[1], y[1]), m(x[2], y[2])] as const
  film.balance.value.setRGB(...three(a.balance, b.balance))
  film.shadow.value.set(...three(a.shadow, b.shadow))
  film.light.value.set(...three(a.light, b.light))
  film.saturation.value = m(a.saturation, b.saturation)
  film.contrast.value = m(a.contrast, b.contrast)
}
