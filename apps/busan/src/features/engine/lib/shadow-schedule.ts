type Triple = number[]

export interface CascadeState {
  frame: number
  eye: Triple
  ahead: Triple
  sun: Triple
}

const away = (a: Triple, b: Triple) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/**
 * 먼 그림자 단계를 이번 프레임에 다시 그릴지. every 프레임에 한 번, 단계마다 어긋난 차례(turn)에 그려 한 프레임에 몰리지 않게 한다.
 * 카메라가 단계 크기에 견줘 많이 움직였거나 크게 돌았거나 해가 움직이면 차례와 상관없이 그린다. 안 그러면 화면 가장자리에 그림자가 빈다.
 */
export const shouldRedraw = (last: CascadeState, now: CascadeState, every: number, turn: number, reach: number) => {
  if ((now.frame + turn) % every === 0 || now.frame - last.frame > every) return true
  return away(last.eye, now.eye) > reach * 0.03 || away(last.ahead, now.ahead) > 0.025 || away(last.sun, now.sun) > 2
}
