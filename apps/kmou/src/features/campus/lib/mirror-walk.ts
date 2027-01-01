/** 위에서 본 그림의 한 변(m), 가운데(three 좌표의 x, z), 높이의 눈금(m). scripts/bake_mirror.py와 같은 값이어야 한다 */
export const MIRROR = { side: 1024, x: -110, z: 100, step: 0.6 }
/** 첫걸음(m) */
export const FIRST = 0.8

/**
 * 걸음마다 거리를 늘리는 배율. 먼 것일수록 성기게 봐도 티가 덜 난다. 걸음이 많은 단계는 촘촘히 걷는다.
 * 성기면 건물의 모서리를 건너뛰어 비친 윤곽에 톱니가 선다.
 */
export const ratioOf = (steps: number) => 1 + 4.6 / steps

/** steps번 걸어 닿는 거리(m) */
export const reachOf = (steps: number) => {
  let t = 0
  for (let i = 0; i < steps; i++) t = t * ratioOf(steps) + FIRST
  return t
}
