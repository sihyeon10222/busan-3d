import { el, releaseAfterPointer } from './dom'
import { text } from './messages'

/** 조작의 값과 손잡이의 범위. 엔진의 ControlPrefs와 같은 모양이다 */
export interface ControlValues {
  look: 'always' | 'walk' | 'off'
  walk: number
  fly: number
  sprint: number
  sensitivity: number
  invert: boolean
}
type Slider = 'walk' | 'fly' | 'sprint' | 'sensitivity'
export type SliderRanges = Record<Slider, { min: number; max: number; step: number }>

const t = text.settings.controls
const LOOKS = ['always', 'walk', 'off'] as const

/** 조작 설정. 옮기는 대로 바로 알린다 */
export const createControlSettings = (first: ControlValues, initial: ControlValues, ranges: SliderRanges, change: (v: ControlValues) => void) => {
  const root = el('div', { class: 'controls' })
  let v = { ...first }
  const put = (p: Partial<ControlValues>) => change((v = { ...v, ...p }))
  const draw = () => {
    const look = el('fieldset', { class: 'choices choices--three' }, el('legend', { text: t.look }))
    for (const k of LOOKS) {
      const input = el('input', { attrs: { type: 'radio', name: 'look', value: k }, on: { change: () => put({ look: k }) } })
      input.checked = v.look === k
      look.append(el('label', {}, input, el('span', { text: t.looks[k] })))
    }
    releaseAfterPointer(look)
    const sliders = (Object.keys(t.sliders) as Slider[]).map((k) => {
      const [name, show] = t.sliders[k]
      const { min, max, step } = ranges[k]
      const out = el('output', { text: show(v[k]) })
      const input = el('input', { attrs: { type: 'range', min, max, step } })
      input.value = String(v[k])
      input.addEventListener('input', () => {
        put({ [k]: Number(input.value) })
        out.textContent = show(v[k])
      })
      // 손잡이에 초점이 남으면 방향키와 스페이스로 움직일 수 없다
      input.addEventListener('pointerup', () => input.blur())
      return el('label', { class: 'slide' }, el('span', { text: name }), input, out)
    })
    const invert = el('input', { attrs: { type: 'checkbox' }, on: { change: (e) => put({ invert: (e.currentTarget as HTMLInputElement).checked }) } })
    invert.checked = v.invert
    const reset = el('button', { class: 'reset', text: t.reset, attrs: { type: 'button' } })
    reset.addEventListener('click', () => {
      put(initial)
      draw()
    })
    root.replaceChildren(
      look,
      el('p', { class: 'hint', text: t.lookHint }),
      ...sliders,
      el('label', { class: 'check' }, invert, el('span', { text: t.invert })),
      reset,
    )
  }
  draw()
  return root
}
