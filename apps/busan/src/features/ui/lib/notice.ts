import { button, el } from './dom'
import { text } from './messages'

/** 잠깐 뜨는 알림 한 줄. keep이면 눌러서 닫을 때까지 남는다. */
export const createNotice = () => {
  const root = el('div', { class: 'notice', attrs: { role: 'status' } })
  let timer = 0
  let held = false
  const hide = () => {
    held = false
    root.classList.remove('notice--on')
    root.replaceChildren()
  }
  /** iOS Safari(27.3)는 이 단추를 두드려도 pointerup까지만 보내고 click을 만들지 않는다. 손을 뗄 때 닫는다 */
  const closer = () => {
    const b = button(text.notice.dismiss, hide)
    b.addEventListener('pointerup', (e) => e.pointerType !== 'mouse' && hide())
    return b
  }
  return {
    root,
    show(message: string, keep = false) {
      clearTimeout(timer)
      held = false
      root.replaceChildren(el('p', { text: message }), ...(keep ? [closer()] : []))
      root.classList.add('notice--on')
      if (!keep) timer = window.setTimeout(hide, 4200)
    },
    /** 일이 끝날 때까지 두는 알림. release로 내린다. 눌러서 닫을 알림이 떠 있으면 덮지 않는다 */
    hold(message: string) {
      if (root.querySelector('button')) return
      clearTimeout(timer)
      root.replaceChildren(el('p', { text: message }))
      root.classList.add('notice--on')
      held = true
    },
    release() {
      if (held) hide()
    },
  }
}

export type FatalKind = keyof Omit<typeof text.fatal, 'retry'>

/** 더 이어 갈 수 없을 때 화면 전체를 대신하는 안내. */
export const createFatal = (kind: FatalKind, detail: string, retry: () => void) => {
  const t = text.fatal[kind]
  const again = button(text.fatal.retry, retry, { class: 'fatal__retry' })
  const root = el(
    'div',
    { class: 'fatal', attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'fatal-title', 'aria-describedby': 'fatal-body' } },
    el(
      'div',
      { class: 'fatal__card' },
      el('h1', { text: t.title, attrs: { id: 'fatal-title' } }),
      el('p', { text: t.body, attrs: { id: 'fatal-body' } }),
      again,
      detail && el('p', { class: 'fatal__detail', text: detail }),
    ),
  )
  return { root, focus: () => again.focus() }
}
