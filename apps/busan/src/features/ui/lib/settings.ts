import { el, releaseAfterPointer, setText } from './dom'
import { text, type QualityMode } from './messages'

const MODES: QualityMode[] = ['auto', 'high', 'medium', 'low']

export interface QualityView {
  mode: QualityMode
  /** 지금 단계(1이 가장 좋음)와 단계 수 */
  level: number
  levels: number
  locked: boolean
  /** 주소의 값으로 고정됨 */
  pinned: boolean
}

export const createSettings = (on: { quality(m: QualityMode): void; fps(show: boolean): void }) => {
  const hint = el('p', { class: 'hint' })
  const level = el('p', { class: 'hint' })
  const inputs = new Map<QualityMode, HTMLInputElement>()
  const quality = el('fieldset', { class: 'choices' }, el('legend', { text: text.settings.quality }))
  for (const m of MODES) {
    const input = el('input', { attrs: { type: 'radio', name: 'quality', value: m }, on: { change: () => on.quality(m) } })
    inputs.set(m, input)
    quality.append(el('label', {}, input, el('span', { text: text.settings.modes[m] })))
  }
  releaseAfterPointer(quality)
  const fps = el('input', { attrs: { type: 'checkbox' }, on: { change: (e) => on.fps((e.currentTarget as HTMLInputElement).checked) } })
  return {
    content: [quality, hint, level, el('label', { class: 'check' }, fps, el('span', { text: text.settings.fps }))],
    showFps: (v: boolean) => (fps.checked = v),
    show(q: QualityView) {
      inputs.get(q.mode)!.checked = true
      for (const i of inputs.values()) i.disabled = q.pinned
      setText(hint, q.pinned ? text.settings.pinned : text.settings.hints[q.mode])
      setText(level, q.pinned || q.mode !== 'auto' ? '' : q.locked ? text.settings.locked : text.settings.level(q.level, q.levels))
    },
  }
}
