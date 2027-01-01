/** 조이스틱이 미는 방향. x = 오른쪽, y = 앞. 길이는 0~1 */
export interface Stick {
  x: number
  y: number
}

const RADIUS = 52

/**
 * 손가락으로 걷는 조이스틱. 누른 자리가 가운데가 되고 끈 만큼 움직인다.
 * 화면 왼쪽 아래의 판에서만 잡히고, 판 밖을 끄는 손가락은 둘러보기로 남는다.
 */
export const createJoystick = (stick: Stick) => {
  const pad = document.createElement('div')
  pad.className = 'stick'
  pad.hidden = true
  const knob = document.createElement('div')
  knob.className = 'stick-knob'
  pad.append(knob)
  let id = -1
  let cx = 0
  let cy = 0
  const set = (x: number, y: number) => {
    const l = Math.hypot(x, y)
    const k = l > RADIUS ? RADIUS / l : 1
    knob.style.transform = `translate(${x * k}px, ${y * k}px)`
    // 가운데 근처의 떨림은 버린다
    const dead = l < 8 ? 0 : 1
    stick.x = ((x * k) / RADIUS) * dead
    stick.y = ((-y * k) / RADIUS) * dead
  }
  pad.addEventListener('pointerdown', (e) => {
    if (id !== -1) return
    id = e.pointerId
    pad.setPointerCapture(id)
    const r = pad.getBoundingClientRect()
    cx = r.left + r.width / 2
    cy = r.top + r.height / 2
    set(e.clientX - cx, e.clientY - cy)
    e.preventDefault()
  })
  pad.addEventListener('pointermove', (e) => e.pointerId === id && set(e.clientX - cx, e.clientY - cy))
  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return
    id = -1
    set(0, 0)
  }
  pad.addEventListener('pointerup', end)
  pad.addEventListener('pointercancel', end)
  return pad
}
