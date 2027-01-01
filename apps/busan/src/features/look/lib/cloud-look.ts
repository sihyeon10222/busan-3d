import { Color } from 'three/webgpu'
import type { N } from '../../../shared/tsl/tsl'

/**
 * 뭉게구름 층의 모양. 밑면의 높이(m), 가장 높이 솟는 두께(m), 공기에 묻히는 거리(m), 돔 그림의 행을 고도로 펴는 지수.
 * 그림자를 읽는 높이(world.cloud.height, 1500m)는 이 층의 아래쪽 1/4이다. 밀도가 가장 넓은 곳이라 그늘과 구름의 윤곽이 맞는다
 */
export const CLOUD = { base: 1290, thick: 720, reach: 30000, rows: 1.6 } as const
/**
 * 도시 밖의 구름. 사진의 뭉게구름은 머리 위에 고르게 흩어지지 않고 수평선 쪽에 무리로 모인다. 도시 한가운데에서 from(m)부터 많아져 to에서 more배가 된다.
 * most = 덮는 비율의 상한(밀도장은 위쪽 30%만 담는다), low = 도시 위의 구름이 솟는 높이의 몫
 */
export const OUTSKIRTS = { from: 9000, to: 22000, more: 4, most: 0.28, low: 0.7 } as const
/** 돔 한 장을 나눠 그리는 세로 띠의 수 */
export const SLICES = 64

const ramp = (t: number) => t * t * (3 - 2 * t)
/** 부드러운 계단(CPU) */
export const blendOf = (from: number, to: number, v: number) => ramp(Math.min(1, Math.max(0, (v - from) / (to - from))))

/** 카메라가 구름 밑면을 지나 오른 정도(0~1). 구름과 그 그늘이 함께 옅어진다 */
export const cloudPassed = (height: number) => blendOf(CLOUD.base - 330, CLOUD.base - 40, height)

/** 한 판을 1로 본 자리의 차이를 가까운 쪽(-0.5~0.5)으로 */
export const wrapped = (v: number) => v - Math.round(v)

/** 고도(sin) → 돔 그림의 행(0~1). 지평선 쪽이 촘촘하다 */
export const rowOf = (y: N): N =>
  y
    .clamp(0, 1)
    .asin()
    .div(Math.PI / 2)
    .pow(1 / CLOUD.rows)

/**
 * 볕 받는 구름과 그늘진 밑면의 밝기: 해의 복사조도와 둘레 하늘빛(world.hazeSky)에 곱하는 몫. 화면에서 사진의 뭉게구름에 맞춘 연출값이다.
 * 볕 받는 쪽은 화면에서 흰 벽과 같은 밝기(245 안팎), 두꺼운 구름의 밑은 푸른 기가 도는 회색(150~170)이 된다
 */
export const LIT = { sun: 0.115, sky: 0.9 }
const UNDER = { sun: 0.02, sky: 0.6 }

/** 환경맵(CPU)에 칠하는 구름의 색: 볕 받는 쪽과 밑. 돔의 셰이더가 내는 색의 양 끝과 같다 */
export const cloudToneColors = (sun: Color, sky: Color) => ({
  bright: sun.clone().multiplyScalar(LIT.sun).add(sky.clone().multiplyScalar(LIT.sky)),
  dark: sun.clone().multiplyScalar(UNDER.sun).add(sky.clone().multiplyScalar(UNDER.sky)),
})
