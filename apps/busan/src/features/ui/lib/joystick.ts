import { el } from './dom'
import { text } from './messages'

/** 손잡이가 끝까지 기우는 거리(px) */
const REACH = 38
/** 이 안쪽의 기울기는 손떨림으로 보고 0으로 둔다 */
const DEAD = 0.14

/** 손잡이의 치우침(px)을 기울기(-1~1)로 바꾼다. 가운데 둘레는 0이고 그 밖에서 0부터 고르게 커진다. */
export const tilt = (dx: number, dy: number, reach = REACH, dead = DEAD) => {
  const d = Math.hypot(dx, dy)
  const k = Math.min(1, d / reach)
  if (k <= dead) return { x: 0, y: 0 }
  const scale = (k - dead) / (1 - dead) / d
  return { x: dx * scale, y: dy * scale }
}

/**
 * 손가락으로 움직이는 화면 조이스틱과 오르내림 단추. 마우스가 없는 기기에서만 보인다(ui.css의 pointer: coarse).
 * 걷기에는 이것이 주된 이동이고, 날 때는 오른쪽의 두 단추로 오르내린다. 화면 낭독기와 자판에는 같은 일을 하는 키가 있어 감춘다.
 */
export const createJoystick = (on: { move(right: number, forward: number): void; lift(v: number): void }) => {
  const knob = el('span', { class: 'stick__knob' })
  const stick = el('div', { class: 'stick' }, knob)
  let finger = -1
  let center = { x: 0, y: 0 }
  const put = (dx: number, dy: number) => {
    const d = Math.hypot(dx, dy)
    const k = d > REACH ? REACH / d : 1
    knob.style.transform = `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`
    const t = tilt(dx, dy)
    // 화면의 위쪽이 앞이다
    on.move(t.x, -t.y)
  }
  const release = (e: PointerEvent) => {
    if (e.pointerId !== finger) return
    finger = -1
    stick.classList.remove('stick--held')
    put(0, 0)
  }
  stick.addEventListener('pointerdown', (e) => {
    if (finger >= 0) return
    finger = e.pointerId
    stick.setPointerCapture(finger)
    stick.classList.add('stick--held')
    const r = stick.getBoundingClientRect()
    center = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    put(e.clientX - center.x, e.clientY - center.y)
    e.preventDefault()
  })
  stick.addEventListener('pointermove', (e) => e.pointerId === finger && put(e.clientX - center.x, e.clientY - center.y))
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) stick.addEventListener(k, release)

  /** 누르고 있는 동안만 움직인다 */
  const hold = (label: string, glyph: string, v: number) => {
    const b = el('button', { class: 'lift__button', text: glyph, attrs: { type: 'button', tabindex: -1, 'aria-label': label } })
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId)
      on.lift(v)
      e.preventDefault()
    })
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(k, () => on.lift(0))
    // 길게 누르면 뜨는 메뉴가 손가락을 가로챈다
    b.addEventListener('contextmenu', (e) => e.preventDefault())
    return b
  }
  const lift = el('div', { class: 'lift' }, hold(text.pad.up, '▲', 1), hold(text.pad.down, '▼', -1))
  return { root: el('div', { class: 'pad', attrs: { 'aria-hidden': true } }, stick, lift) }
}
