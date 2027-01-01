import type { Surface } from '../../../shared/lib/feature'

/** 발소리 한 번을 이루는 것들. 주파수는 Hz, 길이는 초 */
export interface Step {
  /** 뒤꿈치가 바닥을 누르는 낮은 울림 */
  thump: { freq: number; hold: number; gain: number }
  /** 신발 밑창이 닿는 소리. 앞꿈치는 조금 뒤에 작게 한 번 더 난다 */
  tap: { freq: number; q: number; hold: number; gain: number }
  /** 모래알, 잔돌, 마른 잎이 밟혀 자잘하게 부서지는 소리 */
  grit?: { freq: number; count: number; spread: number; gain: number }
  /** 풀이나 카펫을 쓰는 소리 */
  brush?: { freq: number; hold: number; gain: number }
  /** 철판과 계단이 울리는 음들 */
  ring?: { freq: number; hold: number; gain: number }[]
}

/** 단단하고 매끈할수록 밝고 짧게, 무르고 성길수록 어둡고 길게. 크기는 1m 앞의 문소리(0.25)에 견준 값이고 들어 보고 정한 것이 아니다 */
export const STEPS: Record<Surface, Step> = {
  asphalt: {
    thump: { freq: 82, hold: 0.07, gain: 0.075 },
    tap: { freq: 900, q: 0.8, hold: 0.045, gain: 0.111 },
    grit: { freq: 2600, count: 5, spread: 0.08, gain: 0.035 },
  },
  concrete: {
    thump: { freq: 88, hold: 0.06, gain: 0.068 },
    tap: { freq: 1200, q: 0.9, hold: 0.04, gain: 0.119 },
    grit: { freq: 3000, count: 3, spread: 0.06, gain: 0.025 },
  },
  paving: {
    thump: { freq: 95, hold: 0.06, gain: 0.068 },
    tap: { freq: 1700, q: 1, hold: 0.04, gain: 0.136 },
    grit: { freq: 3400, count: 3, spread: 0.06, gain: 0.028 },
  },
  grass: { thump: { freq: 66, hold: 0.09, gain: 0.075 }, tap: { freq: 330, q: 0.7, hold: 0.08, gain: 0.076 }, brush: { freq: 850, hold: 0.17, gain: 0.03 } },
  soil: {
    thump: { freq: 70, hold: 0.09, gain: 0.09 },
    tap: { freq: 420, q: 0.7, hold: 0.07, gain: 0.085 },
    grit: { freq: 1500, count: 4, spread: 0.1, gain: 0.021 },
  },
  leaves: {
    thump: { freq: 66, hold: 0.09, gain: 0.05 },
    tap: { freq: 500, q: 0.7, hold: 0.07, gain: 0.051 },
    grit: { freq: 3200, count: 12, spread: 0.2, gain: 0.075 },
  },
  sand: { thump: { freq: 60, hold: 0.1, gain: 0.068 }, tap: { freq: 380, q: 0.6, hold: 0.09, gain: 0.051 }, brush: { freq: 1500, hold: 0.24, gain: 0.03 } },
  rock: {
    thump: { freq: 90, hold: 0.06, gain: 0.075 },
    tap: { freq: 1300, q: 1, hold: 0.045, gain: 0.119 },
    grit: { freq: 2800, count: 6, spread: 0.11, gain: 0.035 },
  },
  vinyl: { thump: { freq: 105, hold: 0.06, gain: 0.068 }, tap: { freq: 1150, q: 1.1, hold: 0.045, gain: 0.102 } },
  terrazzo: { thump: { freq: 112, hold: 0.05, gain: 0.06 }, tap: { freq: 2100, q: 1.2, hold: 0.04, gain: 0.136 } },
  tile: { thump: { freq: 118, hold: 0.05, gain: 0.053 }, tap: { freq: 2500, q: 1.3, hold: 0.035, gain: 0.136 } },
  wood: { thump: { freq: 125, hold: 0.1, gain: 0.105 }, tap: { freq: 850, q: 1, hold: 0.05, gain: 0.102 }, ring: [{ freq: 215, hold: 0.09, gain: 0.05 }] },
  carpet: { thump: { freq: 74, hold: 0.07, gain: 0.06 }, tap: { freq: 230, q: 0.7, hold: 0.06, gain: 0.043 }, brush: { freq: 520, hold: 0.1, gain: 0.008 } },
  rubber: { thump: { freq: 78, hold: 0.08, gain: 0.075 }, tap: { freq: 420, q: 0.8, hold: 0.05, gain: 0.068 } },
  stairs: {
    thump: { freq: 120, hold: 0.07, gain: 0.083 },
    tap: { freq: 1900, q: 1.1, hold: 0.045, gain: 0.145 },
    ring: [{ freq: 340, hold: 0.07, gain: 0.03 }],
  },
  deck: {
    thump: { freq: 92, hold: 0.13, gain: 0.098 },
    tap: { freq: 1400, q: 1.2, hold: 0.04, gain: 0.102 },
    // 철판의 울림은 배음이 정수배가 아니라서 종이 아니라 철판으로 들린다
    ring: [
      { freq: 311, hold: 0.62, gain: 0.05 },
      { freq: 587, hold: 0.46, gain: 0.032 },
      { freq: 1043, hold: 0.32, gain: 0.018 },
      { freq: 1721, hold: 0.2, gain: 0.01 },
    ],
  },
}
