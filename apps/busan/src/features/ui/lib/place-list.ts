import { el } from './dom'
import { text } from './messages'
import { KEY_PLACES, groupPlaces, type UiPlace } from './places'

/**
 * 지역별 장소 목록. 묶음이 서른이 넘어 처음에는 첫 묶음만 펴고, 맨 위의 권역 줄에서 고른 묶음으로 바로 간다.
 * 지금 있는 장소의 묶음은 스스로 펴진다.
 */
export const createPlaceList = (go: (id: string) => void) => {
  const jump = el('nav', { class: 'regions', attrs: { 'aria-label': text.places.regions } })
  const list = el('div', { class: 'places__list' })
  const root = el('div', { class: 'places' }, jump, list)
  const items = new Map<string, { button: HTMLButtonElement; group: string }>()
  const groups = new Map<string, { head: HTMLButtonElement; body: HTMLElement; chip: HTMLButtonElement; section: HTMLElement }>()
  const open = (name: string, on: boolean) => {
    const g = groups.get(name)
    if (!g) return
    g.head.setAttribute('aria-expanded', String(on))
    g.body.hidden = !on
  }
  const reveal = (name: string) => {
    const g = groups.get(name)
    if (!g) return
    open(name, true)
    for (const [k, o] of groups) o.chip.toggleAttribute('aria-current', k === name)
    // 권역 줄이 위에 붙어 있으므로 그 아래로 오게 한다(scroll-margin-top)
    g.section.scrollIntoView({ block: 'start' })
    g.chip.scrollIntoView({ block: 'nearest', inline: 'center' })
  }
  // 마우스 휠은 세로로만 구른다. 가로로 긴 권역 줄을 휠로 넘길 수 있게 한다
  jump.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      jump.scrollLeft += e.deltaY
      e.preventDefault()
    },
    { passive: false },
  )
  return {
    root,
    fill(places: UiPlace[]) {
      items.clear()
      groups.clear()
      const all = groupPlaces(places)
      list.replaceChildren(
        ...all.map((g, n) => {
          const id = `places-group-${n}`
          const body = el(
            'ul',
            { attrs: { id } },
            ...g.places.map((p) => {
              const key = KEY_PLACES.indexOf(p.id) + 1
              const b = el(
                'button',
                { class: 'place', attrs: { type: 'button', 'data-place': p.id }, on: { click: () => go(p.id) } },
                el('span', { class: 'place__name', text: p.name }),
                el('span', { class: 'place__line', text: p.line }),
                key > 0 && el('kbd', { text: String(key), attrs: { 'aria-label': text.places.key(key) } }),
              )
              items.set(p.id, { button: b, group: g.name })
              return el('li', {}, b)
            }),
          )
          const head = el(
            'button',
            {
              class: 'places__head',
              attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': id },
              on: { click: () => open(g.name, head.getAttribute('aria-expanded') !== 'true') },
            },
            el('span', { class: 'places__name', text: g.name }),
            el('span', { class: 'places__count', text: text.places.count(g.places.length) }),
          )
          const section = el('section', { class: 'places__group', attrs: { 'aria-label': g.name } }, el('h3', {}, head), body)
          const chip = el('button', { class: 'regions__item', text: g.name, attrs: { type: 'button' }, on: { click: () => reveal(g.name) } })
          groups.set(g.name, { head, body, chip, section })
          open(g.name, n === 0)
          return section
        }),
      )
      jump.replaceChildren(...all.map((g) => groups.get(g.name)!.chip))
    },
    /** 지도에서 권역을 골랐을 때처럼 밖에서 묶음을 펴고 그리로 굴린다. */
    reveal,
    mark(id: string | null) {
      for (const [k, o] of items) {
        if (k === id) o.button.setAttribute('aria-current', 'location')
        else o.button.removeAttribute('aria-current')
      }
      const g = id ? items.get(id)?.group : undefined
      if (!g) return
      open(g, true)
      for (const [k, o] of groups) o.chip.toggleAttribute('aria-current', k === g)
    },
  }
}
