/** 변속 단마다의 빠르기 구간(m/s)의 끝. 노선버스는 이 빠르기까지만 달린다 */
const GEARS = [0, 2.8, 5.6, 10, 16]
const IDLE = 700

/** 버스 엔진의 분당 회전수. 단마다 올랐다가 변속하면 떨어진다 */
export const rpmAt = (speed: number) => {
  const v = Math.max(0, speed)
  if (v < 0.05) return IDLE
  let g = 1
  while (g < GEARS.length - 1 && v > GEARS[g]) g++
  const t = Math.min(1, (v - GEARS[g - 1]) / (GEARS[g] - GEARS[g - 1]))
  // 첫 단은 공회전에서 오르고, 다음 단부터는 떨어졌다 다시 오른다
  const low = g === 1 ? IDLE : 1050
  return low + (1850 - low) * t
}

/** 폭발 소리의 높이(Hz). 여섯 기통 4행정이면 한 바퀴에 세 번 터진다 */
export const firingOf = (rpm: number) => (rpm / 60) * 3
export const firingAt = (speed: number) => firingOf(rpmAt(speed))

/** 빠르기를 따라가는 데 걸리는 시간(초). 화면의 버스는 단번에 제 빠르기가 되거나 선다. 출발은 서서히 올라 변속이 들리게 하고, 정차는 제동 소리와 함께 바로 가라앉힌다 */
const CATCH = { up: 1.5, down: 0.3 }

/**
 * 버스 한 대의 엔진. 부를 때마다 화면의 빠르기를 따라간 빠르기와 회전수를 준다.
 * 늦출 때는 회전수가 내려가기만 한다. 단을 거꾸로 밟으며 되살아나면 서 있는 버스가 다시 으르렁거린다.
 */
export const createEngine = () => {
  let v = -1
  let top = Infinity
  return (speed: number, dt: number) => {
    const slowing = v > speed
    v = v < 0 ? speed : v + (speed - v) * (1 - Math.exp(-dt / (slowing ? CATCH.down : CATCH.up)))
    if (!slowing && speed > v + 0.01) top = Infinity
    const rpm = Math.min(top, rpmAt(v))
    if (slowing) top = rpm
    return { v, rpm }
  }
}
