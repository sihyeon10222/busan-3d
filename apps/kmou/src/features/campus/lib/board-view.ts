/** 벽의 판을 마주 볼 때 화면에서 비워 둘 가장자리(CSS 화소): 위의 찾기 칸, 아래의 단추. 좁은 화면은 아래에 조이스틱이 있다 */
const EDGE = { top: 66, bottom: 72, side: 10, stick: 226 }
/** 이보다 좁으면 조이스틱이 가운데 아래까지 온다(ui.css의 좁은 화면) */
const NARROW = 640

/** 지금 화면: 세로 화각(도), 가로 / 세로, 크기(CSS 화소) */
export interface View {
  fov: number
  aspect: number
  width: number
  height: number
}

/**
 * 폭 w, 높이 h(m)의 판이 화면의 빈 자리에 꼭 들어오는 거리(back)와, 판을 그 자리의 가운데에 두려면 판의 가운데보다 얼마나 위를 봐야 하는지(lift).
 */
export const frameBoard = (w: number, h: number, view: View) => {
  const t = 2 * Math.tan((view.fov * Math.PI) / 360)
  const bottom = view.width < NARROW ? EDGE.stick : EDGE.bottom
  const tall = Math.max(0.3, (view.height - EDGE.top - bottom) / view.height)
  const wide = Math.max(0.3, (view.width - EDGE.side * 2) / view.width)
  const back = Math.max(h / (t * tall), w / (t * view.aspect * wide))
  return { back, lift: ((EDGE.top - bottom) / 2 / view.height) * t * back }
}
