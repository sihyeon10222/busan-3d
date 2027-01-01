/**
 * 장면을 낮춰 그리고 시간 누적으로 키울 때(TAAU) 쓸 수 있는 배율. 큰 것부터.
 * 0.6~0.7에서는 창이 촘촘한 먼 고층에 어두운 얼룩이 굳는다(docs/web/v2/caps.md 4.3). 그 사이의 값은 쓰지 않는다.
 */
export const CLEAN_SCALES = [1, 0.85, 0.75, 0.5] as const

/** 깨끗한 배율이 바라는 값보다 이만큼(몫)까지 작으면 버퍼를 줄이지 않고 그 배율로 내려 쓴다 */
const SNAP_DOWN = 0.9

export interface Resolution {
  /** 그리는 버퍼의 화소 배율(renderer.setPixelRatio) */
  ratio: number
  /** 장면 패스의 해상도 배율(버퍼에 대한 몫) */
  scale: number
}

/**
 * 장면을 그릴 배율(want, 화질 칸의 값)과 버퍼의 상한(cap, 기기 배율과 기기 단계의 상한)에서 버퍼의 배율과 장면의 몫을 정한다.
 * 버퍼는 될수록 상한에 두어 키운 결과가 화면의 화소와 맞게 하고, 장면의 몫은 깨끗한 값만 쓴다.
 * 바로 아래에 깨끗한 값이 없으면 위의 값으로 올리고 그만큼 버퍼를 줄인다(장면의 화소 수는 화질 칸의 값 그대로다).
 */
export const fitResolution = (want: number, cap: number): Resolution => {
  if (!(want > 0) || !(cap > 0)) return { ratio: Math.max(want, cap, 0.1), scale: 1 }
  if (want >= cap) return { ratio: cap, scale: 1 }
  const s = want / cap
  const below = CLEAN_SCALES.find((c) => c <= s)
  if (below !== undefined && below >= s * SNAP_DOWN) return { ratio: cap, scale: below }
  const above = [...CLEAN_SCALES].reverse().find((c) => c >= s) ?? 1
  return { ratio: want / above, scale: above }
}
