import { Vector3, type PerspectiveCamera } from 'three/webgpu'
import type { Place } from './search'

/** 한꺼번에 띄우는 이름표의 수 */
const POOL = 28
/** 이름표가 보이는 거리(m). 캠퍼스 밖 기관은 가까이에서만 */
const REACH: Record<string, number> = { campus: 1400, innovation: 1100, cluster: 900 }

/**
 * 건물 지붕 위에 이름표를 띄운다. 가까운 것부터 자리를 주고, 화면에서 겹치는 것은 숨긴다.
 * 이름표는 누를 수 있다(누르면 pick).
 */
export class Labels {
  readonly root = document.createElement('div')
  private places: Place[] = []
  private pool: { el: HTMLButtonElement; place: Place | null }[] = []
  private at = new Vector3()
  private forward = new Vector3()
  private to = new Vector3()

  constructor(private pick: (p: Place) => void) {
    this.root.className = 'labels'
    for (let i = 0; i < POOL; i++) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = 'label'
      el.hidden = true
      const slot = { el, place: null as Place | null }
      el.addEventListener('click', () => slot.place && this.pick(slot.place))
      this.root.append(el)
      this.pool.push(slot)
    }
  }

  set(places: Place[]) {
    this.places = places
  }

  /** 프레임마다. 카메라의 행렬이 갱신된 뒤에 부른다. */
  update(camera: PerspectiveCamera, width: number, height: number) {
    const seen: { p: Place; x: number; y: number; d: number }[] = []
    camera.getWorldDirection(this.forward)
    for (const p of this.places) {
      const d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z, p.top - camera.position.y)
      if (d > (REACH[p.zone] ?? 900) || d < 12) continue
      this.at.set(p.x, p.top + 5, p.z)
      // 등 뒤의 점은 투영하면 좌우가 뒤집혀 화면 안에 들어온다. 뒤집힌 깊이에서는 z로 가릴 수 없어 시선과의 내적으로 거른다
      if (this.to.subVectors(this.at, camera.position).dot(this.forward) < 1) continue
      this.at.project(camera)
      if (Math.abs(this.at.x) > 1.05 || Math.abs(this.at.y) > 1.05) continue
      seen.push({ p, x: (this.at.x * 0.5 + 0.5) * width, y: (0.5 - this.at.y * 0.5) * height, d })
    }
    seen.sort((a, b) => a.d - b.d)
    const taken: { x0: number; x1: number; y0: number; y1: number }[] = []
    let used = 0
    for (const s of seen) {
      if (used >= POOL) break
      // 글자 하나를 13px로 어림한 상자. 정확할 필요는 없고 겹침만 막으면 된다
      const w = s.p.name.length * 13 + 22
      const box = { x0: s.x - w / 2, x1: s.x + w / 2, y0: s.y - 14, y1: s.y + 14 }
      if (taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)) continue
      taken.push(box)
      const slot = this.pool[used++]
      if (slot.place !== s.p) {
        slot.place = s.p
        slot.el.textContent = s.p.name
        slot.el.dataset.zone = s.p.zone
      }
      slot.el.hidden = false
      slot.el.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) translate(-50%, -50%)`
      slot.el.style.opacity = String(Math.min(1, Math.max(0.55, 1.5 - s.d / 600)))
    }
    for (let i = used; i < POOL; i++) this.pool[i].el.hidden = true
  }
}
