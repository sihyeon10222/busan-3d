/** 물가의 거리 그림에 담긴 가장 먼 거리(m). scripts/web/bake_shore_lights.py와 같아야 한다 */
export const SHORE_REACH = 5000
/** 한 걸음에 물가까지 남은 거리의 이만큼을 간다 */
export const STRIDE = 0.95
/** 남은 거리(m)가 이보다 짧으면 물가에 닿은 것으로 치고 멈춘다 */
export const LANDED = 2

/**
 * 밤의 물에서 물가까지 다가가는 걸음 수의 한도. 물가의 거리를 5km까지 구워 두어 넓은 바다도 두세 걸음에 건넌다.
 * 나머지는 부두와 방파제의 모서리를 스쳐 가는 데 쓴다. 모서리 옆에서는 걸음이 짧아져, 12걸음으로는 건너편에 닿지 못한 화소가 꺼지고 빛기둥이 깔때기로 오므라들었다.
 * 낮은 단계는 전과 같은 읽기 수(열두 번)에 맞춘다
 */
export const reachSteps = (tier: number) => (tier === 0 ? 20 : 10)

/** 셰이더(sky-reflection.ts의 shoreLights)와 같은 걸음의 숫자판. away(s) = 시선을 따라 s만큼 간 자리에서 가장 가까운 물가까지의 거리. 반환: 간 거리, 남은 거리, 그림을 읽은 수 */
export const marchShore = (away: (s: number) => number, steps: number) => {
  let s = 4
  let left = SHORE_REACH
  let reads = 0
  for (let i = 0; i < steps && left > LANDED; i++) {
    left = Math.min(SHORE_REACH, away(s))
    s += left * STRIDE
    reads++
  }
  return { s, left, reads }
}
