import type { TimeKey } from './sky'
import { DUSK_VIEW } from './twilight'

type Rgb = readonly [number, number, number]

/** 시간대 하나의 빛. 구운 하늘과 해에 곱하는 값들이다. */
export interface TimeLook {
  /** 하늘 높이에서의 노출(스톱) */
  exposure: number
  /** 화각의 노출(views.json)이 하늘 화각의 값에서 벗어난 만큼을 얼마나 따를지. 낮에는 표 대신 화면의 밝기를 잰다 */
  place: number
  /** 잰 화면 밝기를 따라 노출을 여닫는 몫과, 하늘 화각에서 잰 값(log2 휘도). 이 값일 때 노출이 exposure 그대로다 */
  meter: number
  meterRef: number
  /** 잰 밝기로 노출을 여닫는 범위(스톱). 비우면 낮의 범위(look-controller의 METER_RANGE) */
  meterRange?: readonly [number, number]
  /** 하늘이 밝아도 어두운 화면을 열어 주는 양(스톱). 비우면 metering.ts의 SKY_LEAST */
  skyLeast?: number
  /** 구운 해의 세기에 곱하는 배율. 원본은 해를 0.36배로 줄여 구웠다 */
  sun: number
  /** 보이는 하늘(과 그것을 비추는 반사, 해무)에 곱하는 색 */
  sky: SkyTone
  /** 하늘빛(확산)에 곱하는 색. 구운 하늘빛은 푸르다. 볕 받는 땅과 벽에서 되비친 빛이 섞인 쪽으로 옮긴다 */
  fill: Rgb
  /** 볕 받는 땅과 벽에서 되비친 햇빛의 배율(0이면 끈다) */
  bounce: number
  /** 낮게 깔린 흰 해무의 짙기(원본 17:30 = 1) */
  haze: number
  /** 맑은 공기가 파란빛을 흩는 정도(1 = 해수면의 맑은 공기) */
  air: number
  /** 밤 조명의 세기 */
  night: number
  /** 해나 달이 떠 있는지 */
  up: number
  /** 해가 높은지(world.noon). 가로등이 꺼지고 바닥을 해가 밝힌다 */
  high: number
  /** 다른 기능이 읽는 world.highSun. 1이면 한낮의 그늘 천장(shade.g) */
  highSun: number
  /** 구운 그늘 천장 셋(늦은 오후, 한낮, 오후)의 무게 */
  ceiling: Rgb
  /** 바다의 반짝임에 드는 해나 달빛의 몫 */
  glitter: number
  /** 공기에 번지는 도시 불빛(연출) */
  skyglow: number
  /** 새털구름의 세기 */
  cirrus: number
  /** 뭉게구름이 도시 위의 하늘을 덮는 비율(0이면 없다). 도시 밖으로 나가면 네 배까지 늘어난다(cloud-look.ts의 OUTSKIRTS) */
  cloud: number
}

/** 보이는 하늘에 고도마다 곱하는 색: 지평선, 6도, 25도, 58도 위 */
type SkyTone = readonly [Rgb, Rgb, Rgb, Rgb]

/**
 * 낮의 보이는 하늘. 맑은 날의 사진 셋(aerial의 광안리·해운대·태종대)에서 읽은 고도별 하늘색에 네 단을 맞춘 값이다:
 * 5도 (117, 170, 222), 10도 (85, 152, 215), 20도 (54, 135, 206), 40도 (34, 118, 194). 위로 갈수록 빨강이 먼저 빠진다.
 * 전의 값은 20도의 빨강이 87이라 보랏빛이 돌았고, 10도가 5도와 20도보다 어두워 하늘 가운데에 짙은 띠가 졌다.
 * 맞추는 데 쓴 도구는 남아 있지 않다. 다시 맞출 때는 공기 원근까지 걸린 화면 값을 사진과 견준다
 */
const AFTERNOON_SKY: SkyTone = [
  [0.385, 0.375, 0.49],
  [0.28, 0.47, 0.95],
  [0.45, 1.03, 1.68],
  [0.7, 1.35, 2.35],
]
/** 한낮은 노출이 조금 더 열려 있어 그만큼 하늘을 내린다 */
const NOON_SKY: SkyTone = [
  [0.3, 0.297, 0.385],
  [0.25, 0.39, 0.79],
  [0.42, 0.87, 1.32],
  [0.45, 1, 1.85],
]
/**
 * 늦은 오후(17:30, 해 고도 7도). 해가 낮아 하늘 전체가 따뜻해지므로 빨강을 남긴다.
 * 구운 하늘의 아랫단은 노랗고 어두워 그대로 쓰면 먼 도시가 올리브색 매연에 잠긴다. 같은 시각의 사진(요트에서 본 마린시티)은 지평선이 옅은 살구빛과 하늘색이다
 */
const GOLDEN_SKY: SkyTone = [
  [0.72, 0.66, 0.85],
  [0.57, 0.57, 0.8],
  [1.3, 1.12, 1.68],
  [2.6, 1.7, 2.7],
]

/**
 * 확산으로 드는 하늘빛의 배율. 맑은 날 수평면이 하늘에서 받는 조도는 직사광(법선)의 1/5~1/6인데(직사 60~90klx, 하늘 10~20klx)
 * 구운 하늘에 옛 배율(1.35, 1.03, 0.72)을 곱하면 1/10이라 그늘이 실제의 절반만 밝았다. 해의 배율 2에 맞춰 1/7까지 올린다.
 * 파랑을 덜 올린 까닭: 색 보정 표가 어두운 쪽의 색 차이를 제곱으로 벌려, 수평면의 B/R이 1.3을 넘으면 그늘진 아스팔트가 남색이 된다(사진 1.0~1.6)
 */
const DAY_FILL: Rgb = [2.05, 1.4, 0.8]
/**
 * 늦은 오후의 하늘빛. 해가 7도면 직사광은 두꺼운 공기를 지나며 한낮의 1/4로 줄지만 하늘빛은 그만큼 줄지 않아, 수평면의 하늘빛이 직사광(법선)의 1/4~1/3이다
 * (맑은 날의 어림식으로 직사 25klx, 하늘 6klx. 바닷가의 옅은 연무에서는 직사가 더 준다). 한낮의 비(1/7)를 그대로 두었더니 산그늘에 든 숲이 화면에서 검은 덩어리가 됐다.
 * 1/2.9까지 올린다. 더 어두운 숲은 노출로 여는 대신 여기서 밝힌다: 노출을 1스톱 열면 같은 밝기에서 수평선의 하늘과 볕 든 벽이 7% 넘게 하얗게 날아간다
 */
const GOLDEN_FILL: Rgb = [5.1, 3.4, 1.92]

const same = (v: number): SkyTone => [
  [v, v, v],
  [v, v, v],
  [v, v, v],
  [v, v, v],
]

/**
 * 시간대마다의 값. 사진의 통계(docs/web/v2/work_light.md)에 맞췄다.
 * 하늘은 시간마다 다르다: 한낮은 거의 맑고 수평선 쪽에만 낮은 뭉게구름, 오후는 옅은 새털구름과 뭉게구름 무리, 늦은 오후는 새털구름이 볕을 받아 길게 눕는다.
 * 해는 구운 값의 2배다(원본이 0.36배로 줄여 둔 것을 0.72배까지 되돌림). 보이는 하늘은 그만큼 내려 맑은 하늘이 짙은 파랑으로 남는다.
 */
export const TIME_LOOKS: Record<TimeKey, TimeLook> = {
  noon: {
    exposure: -0.3,
    place: 0,
    meter: 0.75,
    meterRef: -2.19,
    sun: 2,
    sky: NOON_SKY,
    fill: DAY_FILL,
    bounce: 0.55,
    haze: 0.55,
    air: 1.25,
    night: 0,
    up: 1,
    high: 1,
    highSun: 1,
    ceiling: [0, 1, 0],
    glitter: 1,
    skyglow: 0,
    cirrus: 0.25,
    cloud: 0.015,
  },
  afternoon: {
    exposure: -0.38,
    place: 0,
    meter: 0.75,
    meterRef: -2.19,
    sun: 2,
    sky: AFTERNOON_SKY,
    fill: DAY_FILL,
    bounce: 1,
    haze: 0.55,
    air: 1.25,
    night: 0,
    up: 1,
    high: 1,
    highSun: 1,
    ceiling: [0, 0, 1],
    glitter: 1,
    skyglow: 0,
    cirrus: 0.4,
    cloud: 0.03,
  },
  golden: {
    // 그늘의 하늘빛(GOLDEN_FILL)을 올린 만큼 조금 닫는다. 숲처럼 어두운 화면은 skyLeast가 그만큼 더 열어 준다
    exposure: -0.18,
    place: 0,
    meter: 0.75,
    meterRef: -2.67,
    // 산그늘의 숲이 화면을 채운 자리. 이보다 크면 금련산에서 거의 흰 화소가 2%를 넘는다
    skyLeast: 0.5,
    sun: 2,
    sky: GOLDEN_SKY,
    fill: GOLDEN_FILL,
    bounce: 1.9,
    haze: 0.7,
    air: 0.6,
    night: 0,
    up: 1,
    high: 0,
    highSun: 0,
    ceiling: [1, 0, 0],
    glitter: 1,
    skyglow: 0,
    cirrus: 0.75,
    cloud: 0.024,
  },
  dusk: {
    exposure: DUSK_VIEW.exposure,
    // 밤처럼 화면을 잰다. 화각의 노출을 따르면 불 켜진 창이 가득한 거리에서 창과 간판이 하얗게 날아간다
    place: 0,
    meter: 0.8,
    meterRef: -10.5,
    meterRange: [-1.8, 0.2],
    sun: 1,
    sky: same(DUSK_VIEW.sky),
    fill: [1.25, 1.12, 0.85],
    bounce: 1,
    haze: 1.2,
    air: 0,
    night: 0.75,
    up: 0,
    high: 0,
    highSun: 0,
    ceiling: [1, 0, 0],
    glitter: 1,
    skyglow: 0.0005,
    // 노을에는 새털구름만 둔다. 해가 없어 뭉게구름은 노을 앞의 검은 바위처럼 떠 보인다. 높은 얼음 구름은 땅거미 뒤에도 볕을 받아 하늘보다 밝다
    cirrus: 0.7,
    cloud: 0,
  },
  night: {
    exposure: 8.9,
    // 밤에는 화각의 노출(낮의 그늘에 맞춘 값)을 따르지 않는다. 따르면 간판 골목에서 1.2스톱 더 열려 벽과 하늘이 낮처럼 뜬다.
    // 사진기처럼 잰다: 불빛이 화면을 채운 거리에서는 닫아 하늘이 검고 간판이 짙게 남는다. 어두운 곳에서는 거의 열지 않는다(검은 것은 검게)
    place: 0,
    // 하늘 화각에서 잰 값은 -12.7이다. 기준을 그보다 0.4 낮게 두어(metering.ts의 METER_SLACK) 하늘 화각은 그대로고 불빛이 많은 거리부터 닫힌다
    meter: 0.9,
    meterRef: -13.1,
    meterRange: [-2.6, 0.15],
    sun: 1,
    // 거리의 밤하늘은 사진에서 거의 검다(화면 값 11). 하늘 화각의 짙은 파랑이 남는 데까지만 내린다
    sky: same(0.68),
    fill: [2.4, 2.7, 3.2],
    bounce: 1,
    haze: 0.9,
    air: 0,
    night: 1,
    up: 1,
    high: 0,
    highSun: 1,
    // 달의 방향(방위 120도, 고도 18도)으로 구운 천장이 없다. 한낮의 천장을 빌리면 먼 달 그림자가 엉뚱한 쪽으로 진다. 먼 곳은 그늘 없이 둔다
    ceiling: [0, 0, 0],
    glitter: 0.14,
    skyglow: 0.0008,
    cirrus: 0.3,
    cloud: 0,
  },
}
