import { button, el } from './dom'
import { text } from './messages'

export type PanelName = 'places' | 'together' | 'settings' | 'help' | 'info'

/** 아래 판에서 솟는 창. 한 번에 하나만 열리고, 초점을 연 단추로 돌려준다. */
export class Panels {
  readonly root = el('div', { class: 'panels' })
  readonly openers = new Map<PanelName, HTMLButtonElement>()
  private panels = new Map<PanelName, HTMLElement>()
  current: PanelName | null = null
  onChange?: (p: PanelName | null) => void

  add(name: PanelName, heading: string, ...content: HTMLElement[]) {
    const id = `panel-${name}`
    const body = el('div', { class: 'panel__body' }, ...content)
    const panel = el(
      'section',
      { class: `panel panel--${name}`, attrs: { id, role: 'dialog', 'aria-labelledby': `${id}-title`, tabindex: -1, hidden: true } },
      el(
        'header',
        { class: 'panel__head' },
        el('h2', { attrs: { id: `${id}-title` }, text: heading }),
        button(text.controls.close, () => this.close(), { class: 'panel__close' }),
      ),
      body,
    )
    this.panels.set(name, panel)
    this.root.append(panel)
    return panel
  }

  opener(name: PanelName, label: string) {
    const b = button(label, () => this.toggle(name), { class: 'plate__button', attrs: { 'aria-expanded': 'false', 'aria-controls': `panel-${name}` } })
    this.openers.set(name, b)
    return b
  }

  toggle(name: PanelName) {
    if (this.current === name) this.close()
    else this.open(name)
  }

  open(name: PanelName) {
    if (this.current) this.hide(this.current)
    const p = this.panels.get(name)!
    p.hidden = false
    // 보이게 한 다음 프레임에 옮겨야 올라오는 움직임이 그려진다
    requestAnimationFrame(() => p.classList.add('panel--on'))
    this.current = name
    this.openers.get(name)?.setAttribute('aria-expanded', 'true')
    p.focus({ preventScroll: true })
    this.onChange?.(name)
  }

  close() {
    if (!this.current) return false
    const name = this.current
    const inside = this.panels.get(name)!.contains(document.activeElement)
    this.hide(name)
    this.current = null
    if (inside) this.openers.get(name)?.focus({ preventScroll: true })
    this.onChange?.(null)
    return true
  }

  private hide(name: PanelName) {
    const p = this.panels.get(name)!
    p.classList.remove('panel--on')
    p.hidden = true
    this.openers.get(name)?.setAttribute('aria-expanded', 'false')
  }
}
