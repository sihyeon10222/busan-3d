import type { TimeKey } from './sky'

type Rgb = [number, number, number]

/** 한 시간대의 구름. 세기는 모두 연출값이고 사진의 구름에 맞췄다 */
export interface CloudLook {
  /** 뭉게구름이 하늘을 덮는 비율과 가장 높은 두께(m) */
  cover: number
  tall: number
  /** 그늘의 짙기 */
  shade: number
  /** 높은 구름(3.4km 위의 양떼구름과 띠구름): 덮는 비율, 바람 방향으로 늘어난 배수, 두께(m) */
  high: number
  stretch: number
  depth: number
  /** 구름을 비추는 빛. 없으면 땅에 드는 해(달)를 그대로 쓴다. 해가 진 뒤에도 높은 구름에는 아래에서 볕이 든다 */
  sun?: { dir: Rgb; color: Rgb }
  /** 낮은 구름이 그 빛을 받는 몫. 해가 진 뒤에는 지구의 그늘에 들어 어둡다 */
  low: number
  /** 둘레 하늘빛(평균 휘도)에 곱하는 색. 볕 받은 바다와 땅이 밑을 비추는 몫도 들어 있다 */
  fill: Rgb
  /** 바람이 흘려보낸 처음 자리(m). 첫 화면에 구름이 보기 좋게 놓이고 캠퍼스에 볕이 드는 자리를 골랐다 */
  at: [number, number]
}

export const CLOUDS: Record<TimeKey, CloudLook> = {
  noon: { cover: 0.14, tall: 900, shade: 0.85, high: 0.14, stretch: 2.2, depth: 320, low: 1, fill: [1.05, 1, 0.95], at: [0, 0] },
  golden: { cover: 0.11, tall: 800, shade: 0.5, high: 0.34, stretch: 4.5, depth: 380, low: 1, fill: [0.86, 0.8, 0.92], at: [2600, -1800] },
  dusk: {
    cover: 0.1,
    tall: 700,
    shade: 0,
    high: 0.5,
    stretch: 4.5,
    depth: 420,
    sun: { dir: [-0.9985, -0.042, 0.035], color: [0.115, 0.034, 0.0105] },
    low: 0.06,
    fill: [0.9, 0.86, 0.9],
    at: [2600, -1800],
  },
  night: { cover: 0.16, tall: 700, shade: 0.4, high: 0.2, stretch: 2.4, depth: 260, low: 1, fill: [1.05, 0.98, 0.9], at: [5200, 900] },
}

/** 구름이 흐르는 빠르기(m/s, 동·남). 남서풍 */
export const WIND: [number, number] = [7.5, -3.6]
