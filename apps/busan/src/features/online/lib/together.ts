import type { Live } from './live'
import { text } from './messages'
import { nameOf } from './names'
import { linkTo, parsePlace, type Place } from './place-link'

const KEY = 'busan3d:online'
const wanted = () => {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', content = '') => {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = content
  return e
}

/** 함께 보기 창의 내용: 접속한 사람과 그리로 가기, 내 자리 링크, 받은 자리로 이동 */
export const createTogether = (live: Live | null, here: () => Place, warp: (p: Place) => void) => {
  const root = make('div', 'together')
  if (live) {
    const state = make('p', 'together__state')
    state.setAttribute('role', 'status')
    const me = make('p')
    const list = make('ul')
    const box = make('input')
    box.type = 'checkbox'
    box.checked = wanted()
    const label = make('label', 'together__check')
    label.append(box, text.online)
    const draw = () => {
      const on = live.state === 'on'
      const n = live.peers.size
      state.textContent = live.state === 'on' ? (n ? text.count(n + 1) : text.alone) : text.states[live.state]
      me.textContent = on ? text.me(nameOf(live.me)) : ''
      list.replaceChildren(
        ...[...live.peers.keys()].map((id) => {
          const go = make('button', '', text.go)
          go.type = 'button'
          go.setAttribute('aria-label', text.goTo(nameOf(id)))
          go.addEventListener('click', () => {
            const p = live.peers.get(id)?.place
            // 그 사람의 등 뒤 4m에 선다. 같은 자리에 서면 서로 겹쳐 보이지 않는다
            if (p) warp({ ...p, x: p.x + Math.sin(p.yaw) * 4, z: p.z + Math.cos(p.yaw) * 4, pitch: 0 })
          })
          const li = make('li')
          li.append(make('span', '', nameOf(id)), go)
          return li
        }),
      )
    }
    live.onChange = draw
    box.addEventListener('change', () => {
      try {
        localStorage.setItem(KEY, box.checked ? '1' : '0')
      } catch {
        // 저장소를 못 쓰면 이번 한 번만 적용된다
      }
      if (box.checked) live.start()
      else live.stop()
    })
    root.append(make('h3', '', text.title), label, make('p', '', text.onlineHint), state, me, list)
    draw()
    if (wanted()) live.start()
  }
  const said = make('p')
  said.setAttribute('role', 'status')
  const input = make('input')
  input.type = 'text'
  input.placeholder = text.input
  input.setAttribute('aria-label', text.input)
  input.autocomplete = 'off'
  const copy = make('button', 'together__wide', text.copy)
  copy.type = 'button'
  copy.addEventListener('click', () => {
    const link = linkTo(here(), location.href)
    const fail = () => {
      input.value = link
      input.select()
      said.textContent = text.copyFailed
    }
    if (!navigator.clipboard) return fail()
    navigator.clipboard.writeText(link).then(() => (said.textContent = text.copied), fail)
  })
  const move = make('button', '', text.move)
  move.type = 'submit'
  const form = make('form')
  form.append(input, move)
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const p = parsePlace(input.value)
    said.textContent = p ? '' : text.wrong
    if (!p) return
    input.value = ''
    input.blur()
    warp(p)
  })
  // 조작 쪽의 W A S D와 숫자 키가 글자를 가로채지 않게 한다. Esc는 창을 닫게 둔다
  input.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation())
  root.append(make('h3', '', text.place), copy, form, said)
  return root
}
