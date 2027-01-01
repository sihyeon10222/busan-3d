import { el, releaseAfterPointer } from './dom'
import { text, type TimeId } from './messages'

const TIMES: TimeId[] = ['noon', 'afternoon', 'golden', 'dusk', 'night']

/** 수평선 위를 오르내리는 해로 시간대를 고른다. 해의 높이가 곧 상태 표시다. */
export const createTimeControl = (set: (t: TimeId) => void) => {
  const inputs = new Map<TimeId, HTMLInputElement>()
  const root = el(
    'fieldset',
    { class: 'time' },
    el('legend', { class: 'hidden', text: text.timeLabel }),
    el('span', { class: 'time__line', attrs: { 'aria-hidden': true } }),
    el('span', { class: 'time__sun', attrs: { 'aria-hidden': true } }),
  )
  for (const t of TIMES) {
    const input = el('input', { attrs: { type: 'radio', name: 'time', value: t }, on: { change: () => set(t) } })
    inputs.set(t, input)
    root.append(el('label', { class: 'time__item' }, input, el('span', { text: text.times[t] })))
  }
  releaseAfterPointer(root)
  return {
    root,
    show(t: TimeId) {
      inputs.get(t)!.checked = true
      root.dataset.time = t
    },
  }
}
