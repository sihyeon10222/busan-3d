import { el, setText } from './dom'
import { text } from './messages'

export type LoadStep = keyof typeof text.loading.steps

export interface LoadProgress {
  step: LoadStep
  /** 이 단계에서 끝낸 조각과 모두(실제로 센 값) */
  done?: number
  total?: number
}

/** 단계가 전체에서 차지하는 몫. 이 컴퓨터에서 첫 화면이 열릴 때까지 걸린 시간의 비율로 정했다. */
const SHARE: [LoadStep, number][] = [
  ['program', 0.08],
  ['light', 0.22],
  ['ground', 0.15],
  ['tiles', 0.43],
  ['details', 0.12],
]

/** 수평선이 화면 위에서 몇 할 지점에 오는지. 안개 속의 선이 걷힌 뒤의 실제 수평선과 이어지게 한다. */
export const horizonAt = (pitch: number, hfov: number, aspect: number, maxVfov = 180) => {
  const half = Math.min(Math.tan((hfov * Math.PI) / 360) / aspect, Math.tan((maxVfov * Math.PI) / 360))
  return Math.min(0.72, Math.max(0.12, 0.5 + Math.tan(pitch) / half / 2))
}

/** 해무에 덮인 바다. 수평선이 받은 만큼 그어지고, 다 되면 안개가 걷힌다. */
export const createLoading = () => {
  const line = el('div', { class: 'fog__line' })
  const status = el('span', { class: 'fog__status' })
  const count = el('span', { class: 'fog__count' })
  const steps = el('span', { class: 'fog__step' })
  const bar = el(
    'div',
    { class: 'fog__bar', attrs: { role: 'progressbar', 'aria-label': text.loading.label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 } },
    line,
    el('div', { class: 'fog__sun' }),
  )
  const root = el(
    'div',
    { class: 'fog' },
    bar,
    el(
      'div',
      { class: 'fog__text' },
      el('h1', { class: 'fog__title', text: text.title }),
      el('p', { class: 'fog__state', attrs: { 'aria-live': 'polite' } }, status, count),
      steps,
    ),
  )
  let shown = 0
  const update = (p: LoadProgress) => {
    const i = SHARE.findIndex(([k]) => k === p.step)
    const part = p.total ? Math.min(1, (p.done ?? 0) / p.total) : 0
    const all = SHARE.slice(0, i).reduce((a, [, s]) => a + s, 0) + SHARE[i][1] * part
    // 나중에 분모가 늘어도 선이 뒤로 가지는 않게 한다
    shown = Math.max(shown, all)
    root.style.setProperty('--done', shown.toFixed(4))
    bar.setAttribute('aria-valuenow', String(Math.round(shown * 100)))
    setText(status, text.loading.steps[p.step])
    setText(count, p.total ? text.loading.count(p.done ?? 0, p.total) : '')
    setText(steps, text.loading.step(i + 1, SHARE.length))
  }
  update({ step: 'program' })
  return {
    root,
    update,
    horizon: (at: number) => root.style.setProperty('--horizon', `${(at * 100).toFixed(2)}%`),
    /** 안개를 걷고 자리를 비운다. */
    lift: () => {
      root.style.setProperty('--done', '1')
      root.classList.add('fog--lifting')
      const gone = () => root.remove()
      root.addEventListener('transitionend', (e) => e.target === root && gone())
      // 전환이 꺼진 환경에서도 반드시 치운다
      setTimeout(gone, 2600)
    },
  }
}
