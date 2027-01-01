import { button, el, setText } from './dom'
import { text, tourText } from './messages'

export interface TourView {
  playing: boolean
  /** 지금 구간 번호 */
  part: number
  /** 전체에서 지난 비율(0~1) */
  progress: number
}

export interface TourHandlers {
  toggle(): void
  stop(): void
  skip(part: number): void
}

/** 비행 구간을 지역으로 묶은 진행 줄. 누르면 그 지역의 첫 구간으로 간다. */
export const createTourBar = (on: TourHandlers) => {
  const toggle = button('', () => on.toggle(), { class: 'tourbar__main' })
  const track = el('div', { class: 'tourbar__track', attrs: { role: 'group', 'aria-label': text.tour.progress } })
  const root = el(
    'div',
    { class: 'tourbar' },
    toggle,
    track,
    button(text.tour.stop, () => on.stop(), { class: 'tourbar__stop' }),
  )
  /**
   * 이름이 칸보다 길면 이웃 이름을 덮는다. 그런 칸은 지금 지나는 구간과 가리킨 칸만 이름을 보인다.
   * 지금 구간의 이름은 오른쪽에 자리가 모자라면 칸의 오른쪽 끝에 맞춰 안쪽으로 뻗는다
   */
  const fit = () => {
    const end = track.getBoundingClientRect().right
    for (const a of areas) {
      const name = a.node.firstElementChild as HTMLElement
      const box = a.node.getBoundingClientRect()
      a.node.classList.toggle('tourbar__area--tight', name.offsetWidth > box.width)
      a.node.classList.toggle('tourbar__area--end', box.left + name.offsetWidth > end)
    }
  }
  // 투어가 시작되어 줄이 나타날 때와 창의 크기가 바뀔 때 다시 잰다
  new ResizeObserver(fit).observe(track)
  let areas: { from: number; to: number; first: number; last: number; node: HTMLButtonElement }[] = []
  return {
    root,
    parts(parts: { name: string; start: number; end: number }[]) {
      const total = parts.at(-1)?.end ?? 1
      areas = []
      parts.forEach((p, i) => {
        const area = tourText[p.name]?.area ?? p.name
        const last = areas.at(-1)
        if (last && last.node.dataset.area === area) {
          last.to = p.end / total
          last.last = i
          return
        }
        const node = button('', () => on.skip(i), { class: 'tourbar__area', attrs: { 'aria-label': text.tour.skip(area), 'data-area': area } })
        node.append(el('span', { class: 'tourbar__name', text: area }))
        areas.push({ from: p.start / total, to: p.end / total, first: i, last: i, node })
      })
      for (const a of areas) a.node.style.flexGrow = String(a.to - a.from)
      track.replaceChildren(...areas.map((a) => a.node))
      fit()
    },
    update(v: TourView) {
      setText(toggle, v.playing ? text.tour.pause : text.tour.resume)
      root.classList.toggle('tourbar--paused', !v.playing)
      for (const a of areas) {
        a.node.style.setProperty('--done', String(Math.min(1, Math.max(0, (v.progress - a.from) / (a.to - a.from)))))
        if (v.part >= a.first && v.part <= a.last) a.node.setAttribute('aria-current', 'step')
        else a.node.removeAttribute('aria-current')
      }
    },
  }
}
