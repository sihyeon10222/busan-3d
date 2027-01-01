import type { PerspectiveCamera } from 'three/webgpu'
import { el, setText } from './dom'
import { text } from './messages'
import { BEARINGS, type Bearing } from './places'

const CARDINALS = [
  { name: text.compass.n, x: 0, z: -1 },
  { name: text.compass.e, x: 1, z: 0 },
  { name: text.compass.s, x: 0, z: 1 },
  { name: text.compass.w, x: -1, z: 0 },
]

interface Mark {
  root: HTMLElement
  far?: HTMLElement
  width: number
  x: number
  shown: boolean
}

/**
 * 전망대 난간의 안내판처럼, 화면에서 그 장소가 보이는 자리 바로 아래에 이름을 새긴다.
 * 이름이 겹치면 순위가 낮은 쪽을 숨긴다.
 */
export const createBearing = (go: (b: Bearing) => void) => {
  const make = (label: string, b?: Bearing): Mark => {
    const far = b ? el('span', { class: 'mark__far' }) : undefined
    const root = b
      ? el('button', { class: 'mark', attrs: { type: 'button', tabindex: -1 }, on: { click: () => go(b) } }, el('span', { text: label }), far)
      : el('span', { class: 'mark mark--cardinal', attrs: { 'aria-hidden': true } }, el('span', { text: label }))
    return { root, far, width: 0, x: 0, shown: false }
  }
  const marks = [...BEARINGS].sort((a, b) => a.rank - b.rank).map((b) => ({ b, m: make(b.name, b) }))
  const cardinals = CARDINALS.map((c) => ({ c, m: make(c.name) }))
  const root = el(
    'div',
    { class: 'bearing', attrs: { role: 'group', 'aria-label': text.bearing } },
    ...cardinals.map((k) => k.m.root),
    ...marks.map((k) => k.m.root),
  )

  const place = (m: Mark, x: number, taken: [number, number][]) => {
    if (!m.width) m.width = m.root.offsetWidth
    const half = m.width / 2 + 7
    const ok = x > half && x < innerWidth - half && !taken.some(([a, b]) => x - half < b && x + half > a)
    if (ok) taken.push([x - half, x + half])
    if (ok !== m.shown) {
      m.root.classList.toggle('mark--on', ok)
      if (m.root instanceof HTMLButtonElement) m.root.tabIndex = ok ? 0 : -1
      m.shown = ok
    }
    if (ok && Math.abs(x - m.x) > 0.2) {
      m.x = x
      m.root.style.transform = `translate3d(${(x - m.width / 2).toFixed(1)}px,0,0)`
    }
  }

  return {
    root,
    /** 화면 너비가 바뀌거나 글꼴이 바뀌면 다시 잰다. */
    measure: () => [...marks, ...cardinals].forEach((k) => (k.m.width = 0)),
    update(camera: PerspectiveCamera) {
      const taken: [number, number][] = []
      // three를 불러오기 전에도 화면이 떠야 해서 행렬 곱을 직접 쓴다
      const e = camera.matrixWorldInverse.elements
      const f = camera.projectionMatrix.elements[0]
      const screen = (x: number, y: number, z: number) => {
        const depth = -(e[2] * x + e[6] * y + e[10] * z + e[14])
        // 카메라 뒤쪽이면 화면에 나올 수 없다
        if (depth < 1) return -1e4
        return (((f * (e[0] * x + e[4] * y + e[8] * z + e[12])) / depth + 1) / 2) * innerWidth
      }
      const p = camera.position
      for (const { b, m } of marks) {
        const d = Math.hypot(b.x - p.x, b.z - p.z)
        if (d < 260) {
          place(m, -1e4, taken)
          continue
        }
        const far = text.distance(d)
        if (far.length !== m.far!.textContent.length) m.width = 0
        setText(m.far!, far)
        place(m, screen(b.x, b.y, b.z), taken)
      }
      for (const { c, m } of cardinals) place(m, screen(p.x + c.x * 1e5, p.y, p.z + c.z * 1e5), taken)
    },
  }
}
