import type { PerspectiveCamera } from 'three/webgpu'
import type { BuildingFacts, Prompt, Volumes } from '../../shared/lib/feature'
import { dataUrl, homeUrl } from '../../shared/lib/env'
import { createJoystick, type Stick } from './lib/joystick'
import { createLoadBadge } from './lib/load-badge'
import { Labels } from './lib/labels'
import { text } from './lib/messages'
import { searchPlaces, type Place } from './lib/search'
import './ui.css'

export type { Place } from './lib/search'
export { text } from './lib/messages'

export type TimeName = 'noon' | 'golden' | 'dusk' | 'night'
const TIMES: TimeName[] = ['noon', 'golden', 'dusk', 'night']
const PRESETS = ['auto', 'low', 'medium', 'high', 'ultra']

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
export interface ControlSetup {
  now: ControlValues
  initial: ControlValues
  ranges: Record<Slider, { min: number; max: number; step: number }>
}

export interface UiState {
  time: TimeName
  walking: boolean
  lamps: boolean
  sound: boolean
  volumes: Volumes
  controls: ControlSetup
  /** 고른 화질(auto 포함)과 실제로 도는 단계 */
  preset: string
  active: string
  webgpu: boolean
  /** 세부 항목: ssr, ao, bloom, aa, gi */
  options: Record<string, boolean>
  /** 단계마다의 세부 항목 기본값(auto 포함). 단계를 바꾸면 세부 항목이 이 값으로 돌아간다 */
  defaults: Record<string, Record<string, boolean>>
}

export interface UiHandlers {
  time(t: TimeName): void
  walk(): void
  lamps(): void
  sound(): void
  /** 소리 크기는 옮기는 대로 바로 적용한다 */
  volumes(v: Volumes): void
  /** 조작 설정은 옮기는 대로 바로 적용한다 */
  controls(v: ControlValues): void
  tour(): void
  goTo(p: Place): void
  /** 층수와 층마다의 방. 모르면 null */
  about(id: string): Promise<BuildingFacts | null>
  /** 그래픽 설정을 저장하고 다시 연다 */
  apply(preset: string, options: Record<string, boolean>): void
}

type Child = Node | string | null | false
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...children: Child[]) => {
  const el = document.createElement(tag)
  const { class: cls, ...rest } = props
  if (cls) el.className = cls
  Object.assign(el, rest)
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false))
  return el
}

/** 화면 위의 글자와 단추 전부. 장면은 모르고, 누른 것을 handlers로 알린다. */
export class Ui {
  /** 조이스틱이 미는 방향. 조작 쪽이 프레임마다 읽는다 */
  readonly stick: Stick = { x: 0, y: 0 }
  private root = h('div', { class: 'ui' })
  private veil = h('div', { class: 'veil' })
  private stepText = h('p', { class: 'step' }, text.loading)
  private labels = new Labels((p) => this.show(p))
  private handlers: UiHandlers | null = null
  private state: UiState | null = null
  private places: Place[] = []
  private card = h('section', { class: 'card panel', hidden: true })
  private sheet = h('section', { class: 'sheet panel', hidden: true })
  private timeButtons = new Map<TimeName, HTMLButtonElement>()
  private walkButton = h('button', { class: 'toggle', type: 'button' })
  private lampButton = h('button', { class: 'toggle', type: 'button' })
  private soundButton = h('button', { class: 'round panel', type: 'button' })
  private tourButton = h('button', { class: 'round panel', type: 'button', title: text.tour.start }, '▶')
  private touch = matchMedia('(pointer: coarse)').matches
  private promptBox = h('div', { class: 'prompt', hidden: true })
  private placeBox = h('div', { class: 'place panel', hidden: true })
  private badge = createLoadBadge()
  private aim = h('div', { class: 'aim', hidden: true }, h('p', {}, text.looking))
  private asked: Prompt | null = null
  /** 고르는 단추들이 펼쳐져 있는지 */
  private choosing = false

  constructor(host: HTMLElement) {
    this.veil.append(h('h1', {}, text.title), this.stepText)
    this.veil.setAttribute('role', 'status')
    this.root.append(this.veil)
    host.append(this.root)
  }

  /** 여는 동안의 단계 */
  step(label: string) {
    this.stepText.textContent = label
  }

  fail(message: string) {
    this.stepText.textContent = message
    this.veil.classList.remove('gone')
  }

  /** 여는 화면을 걷는다 */
  reveal() {
    this.veil.classList.add('gone')
  }

  /** 장면이 준비되면 조작 화면을 짓는다. 여는 화면은 첫 프레임들이 그려진 뒤에 reveal이 걷는다 */
  open(handlers: UiHandlers, state: UiState, places: Place[]) {
    this.handlers = handlers
    this.state = { ...state }
    this.places = places
    this.labels.set(places)
    this.root.prepend(this.labels.root)
    this.root.append(this.top(), this.bottom(), this.card, this.sheet, this.promptBox, this.placeBox, this.aim, this.badge.root)
    this.placeBox.setAttribute('role', 'status')
    const pad = createJoystick(this.stick)
    pad.hidden = !this.touch
    this.root.append(pad)
    this.sync()
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return
      this.card.hidden = true
      this.sheet.hidden = true
    })
  }

  /** 프레임마다: left = 아직 받지 않은 것의 수 */
  filling(left: number, now: number) {
    this.badge.update(left, now)
  }

  /** 마우스만 움직여 둘러보는 동안 가운데에 점을 찍고 창을 닫는다 */
  looking(on: boolean) {
    this.aim.hidden = !on
    if (on) this.card.hidden = this.sheet.hidden = true
  }

  /** 바뀐 상태를 단추에 비춘다. */
  set(patch: Partial<UiState>) {
    if (!this.state) return
    Object.assign(this.state, patch)
    this.sync()
  }

  /** 프레임마다: 이름표를 카메라에 맞춘다. 건물 안에서는 벽 너머 건물의 이름표가 떠 보이므로 감춘다. */
  frame(camera: PerspectiveCamera, indoors = false) {
    if (!this.handlers) return
    this.labels.root.hidden = indoors
    if (!indoors) this.labels.update(camera, innerWidth, innerHeight)
  }

  /** 다가가면 뜨는 할 일. 같은 것이면 다시 그리지 않는다 */
  prompt(p: Prompt | null) {
    const same = p?.label === this.asked?.label && p?.note === this.asked?.note && p?.choices?.length === this.asked?.choices?.length
    const kept = p?.label === this.asked?.label && p?.choices?.length === this.asked?.choices?.length
    this.asked = p
    if (same) return
    if (!kept) this.choosing = false
    this.drawPrompt()
  }

  /** 지금 뜬 할 일을 한다(자판의 E). 고를 것이 있으면 펼친다 */
  use() {
    const p = this.asked
    if (!p) return
    if (p.choices) {
      this.choosing = !this.choosing
      this.drawPrompt()
    } else p.run?.()
  }

  /** 지금 있는 곳(건물, 층, 방) */
  place(name: string | null) {
    if (this.placeBox.textContent !== (name ?? '')) this.placeBox.textContent = name ?? ''
    this.placeBox.hidden = !name
  }

  private drawPrompt() {
    const p = this.asked
    this.promptBox.hidden = !p
    if (!p) return
    const note = p.note ? h('p', { class: 'note panel' }, p.note) : null
    if (!p.label) return this.promptBox.replaceChildren(...(note ? [note] : []))
    const main = h('button', { class: 'primary', type: 'button' }, this.touch ? p.label : text.prompt(p.label))
    main.addEventListener('click', () => this.use())
    const picks =
      this.choosing && p.choices
        ? p.choices.map((c) => {
            const b = h('button', { class: 'quiet panel', type: 'button' }, c.label)
            b.addEventListener('click', () => {
              this.choosing = false
              this.drawPrompt()
              // 펼친 뒤에 할 일이 새로 만들어졌을 수 있다. 같은 이름의 지금 것을 부른다
              ;(this.asked?.choices?.find((q) => q.label === c.label) ?? c).run()
            })
            return b
          })
        : []
    this.promptBox.replaceChildren(...(note ? [note] : []), h('div', { class: 'picks' }, ...picks), main)
  }

  private sync() {
    const s = this.state!
    for (const [k, b] of this.timeButtons) b.setAttribute('aria-pressed', String(k === s.time))
    this.walkButton.textContent = s.walking ? text.walk.on : text.walk.off
    this.walkButton.setAttribute('aria-pressed', String(s.walking))
    this.lampButton.replaceChildren(h('span', { class: 'long' }, s.lamps ? text.lamps.on : text.lamps.off), h('span', { class: 'short' }, text.lamps.short))
    this.lampButton.setAttribute('aria-label', s.lamps ? text.lamps.on : text.lamps.off)
    this.lampButton.setAttribute('aria-pressed', String(s.lamps))
    this.soundButton.textContent = s.sound ? '🔊' : '🔇'
    this.soundButton.setAttribute('aria-label', s.sound ? text.sound.off : text.sound.on)
    this.soundButton.title = s.sound ? text.sound.off : text.sound.on
  }

  private top() {
    const input = h('input', {
      type: 'search',
      placeholder: innerWidth < 640 ? text.search.placeholderShort : text.search.placeholder,
      autocomplete: 'off',
      enterKeyHint: 'search',
    })
    input.setAttribute('aria-label', text.search.label)
    const list = h('ul', { class: 'results', hidden: true })
    let found: Place[] = []
    const render = () => {
      found = searchPlaces(this.places, input.value)
      list.hidden = !input.value.trim()
      list.replaceChildren(
        ...(found.length
          ? found.map((p) => {
              const b = h(
                'button',
                { type: 'button' },
                h('span', { class: 'code' }, p.id),
                h('span', {}, p.name),
                h('span', { class: 'kind' }, text.kinds[p.kind] ?? ''),
              )
              b.addEventListener('click', () => choose(p))
              return h('li', {}, b)
            })
          : [h('li', { class: 'none' }, text.search.none)]),
      )
    }
    const choose = (p: Place) => {
      input.value = ''
      list.hidden = true
      input.blur()
      this.show(p)
      this.handlers!.goTo(p)
    }
    input.addEventListener('input', render)
    input.addEventListener('keydown', (e) => {
      // 조작 쪽의 W A S D가 글자를 가로채지 않게 한다
      e.stopPropagation()
      if (e.key === 'Enter' && found[0]) choose(found[0])
      if (e.key === 'Escape') {
        input.value = ''
        list.hidden = true
        input.blur()
      }
    })
    const find = h('div', { class: 'find panel' }, h('label', { class: 'find-row' }, h('b', {}, text.title), input), list)
    const settings = h('button', { class: 'round panel', type: 'button', title: text.settings.open }, '⚙')
    settings.setAttribute('aria-label', text.settings.open)
    settings.addEventListener('click', () => this.toggleSheet('settings'))
    const info = h('button', { class: 'round panel', type: 'button', title: text.info.open }, 'i')
    info.setAttribute('aria-label', text.info.open)
    info.addEventListener('click', () => this.toggleSheet('info'))
    const together = h('button', { class: 'round panel', type: 'button', title: text.together.open }, '👥')
    together.setAttribute('aria-label', text.together.open)
    together.addEventListener('click', () => this.toggleSheet('together'))
    this.soundButton.addEventListener('click', () => this.handlers!.sound())
    this.tourButton.setAttribute('aria-label', text.tour.start)
    this.tourButton.addEventListener('click', () => this.handlers!.tour())
    return h('div', { class: 'top' }, find, h('div', { class: 'spacer' }), this.tourButton, this.soundButton, together, settings, info)
  }

  private bottom() {
    const seg = h('div', { class: 'seg panel' })
    seg.setAttribute('role', 'group')
    seg.setAttribute('aria-label', text.time.label)
    for (const t of TIMES) {
      const b = h('button', { type: 'button' }, h('span', { class: 'long' }, text.time[t]), h('span', { class: 'short' }, text.timeShort[t]))
      b.setAttribute('aria-label', text.time[t])
      b.addEventListener('click', () => this.handlers!.time(t))
      this.timeButtons.set(t, b)
      seg.append(b)
    }
    this.walkButton.addEventListener('click', () => this.handlers!.walk())
    this.lampButton.addEventListener('click', () => this.handlers!.lamps())
    return h('div', { class: 'bottom' }, seg, this.walkButton, this.lampButton)
  }

  /** 시설 번호로 건물 카드를 연다(장면에서 건물을 눌렀을 때) */
  showPlace(id: string) {
    const p = this.places.find((q) => q.id === id)
    if (p) this.show(p)
  }

  /** 층수와 출처, 층마다의 방과 그 층으로 가는 단추 */
  private facts(f: BuildingFacts, ship: boolean) {
    const size = [ship ? text.facts.decks(f.floors) : text.facts.floors(f.floors, f.basement), f.gross ? text.facts.gross(f.gross) : '']
      .filter(Boolean)
      .join(' · ')
    const rows = [...f.levels].reverse().map((l) => {
      const b = h(
        'button',
        { type: 'button', title: text.facts.go(l.name) },
        h('b', {}, l.name),
        h('span', {}, l.rooms || text.facts.none),
        h('i', {}, text.facts.enter),
      )
      b.setAttribute('aria-label', `${text.facts.go(l.name)}. ${l.rooms}`)
      b.addEventListener('click', () => {
        this.card.hidden = true
        l.go()
      })
      return h('li', {}, b)
    })
    return [h('p', { class: 'size' }, size), ...(rows.length ? [h('h3', {}, text.facts.title), h('ul', { class: 'floors' }, ...rows)] : [])]
  }

  /** 건물 카드: 번호, 이름, 유형, 층수, 층마다의 방, 그리고 가기 */
  private show(p: Place) {
    const go = h('button', { class: 'primary', type: 'button' }, text.place.go)
    go.addEventListener('click', () => this.handlers!.goTo(p))
    const close = h('button', { class: 'quiet', type: 'button' }, text.place.close)
    close.addEventListener('click', () => (this.card.hidden = true))
    const more = h('div', { class: 'facts' })
    this.card.replaceChildren(
      h('div', { class: 'meta' }, `${p.id} · ${text.kinds[p.kind] ?? ''}`),
      h('h2', {}, p.name),
      more,
      p.interior ? '' : h('p', { class: 'hint' }, text.place.exterior),
      h('div', { class: 'row' }, go, close),
    )
    // 층 안내는 처음 열 때 받는다. 그사이 다른 건물을 열었으면 버린다
    const mine = ++this.shown
    void this.handlers!.about(p.id).then((f) => f && mine === this.shown && more.replaceChildren(...this.facts(f, p.kind === 'ship')))
    this.card.hidden = false
  }

  private shown = 0
  /** 함께 보기 창에 놓을 것. 장면 쪽이 준다 */
  together: HTMLElement | null = null
  private open_: 'settings' | 'info' | 'together' | null = null
  private toggleSheet(which: 'settings' | 'info' | 'together') {
    if (this.open_ === which && !this.sheet.hidden) {
      this.sheet.hidden = true
      return
    }
    this.open_ = which
    const content = which === 'settings' ? this.settings() : which === 'info' ? this.info() : this.together ? [this.together] : []
    this.sheet.replaceChildren(...content)
    this.sheet.hidden = false
  }

  private settings() {
    const s = this.state!
    let preset = s.preset
    const options = { ...s.options }
    const choices = h('div', { class: 'choices' })
    choices.setAttribute('role', 'radiogroup')
    choices.setAttribute('aria-label', text.settings.preset)
    const boxes = new Map<string, HTMLInputElement>()
    for (const p of PRESETS) {
      const radio = h('input', { type: 'radio', name: 'preset', value: p, checked: p === preset })
      radio.addEventListener('change', () => {
        preset = p
        // 단계를 바꾸면 세부 항목은 그 단계의 기본값으로 돌아간다
        for (const [k, box] of boxes) box.checked = options[k] = !!s.defaults[p]?.[k]
      })
      choices.append(h('label', { class: 'choice' }, radio, h('span', {}, text.settings.presets[p]), h('small', {}, text.settings.presetHint[p])))
    }
    const checks = Object.keys(text.settings.options).map((k) => {
      const box = h('input', { type: 'checkbox', checked: !!options[k] })
      box.addEventListener('change', () => (options[k] = box.checked))
      boxes.set(k, box)
      return h('label', { class: 'check' }, box, text.settings.options[k])
    })
    const apply = h('button', { class: 'primary', type: 'button' }, text.settings.apply)
    apply.addEventListener('click', () => this.handlers!.apply(preset, options))
    return [
      this.controlSettings(),
      ...this.volumeSliders(),
      h('h2', {}, text.settings.title),
      h('p', {}, text.settings.current(text.settings.presets[s.active] ?? s.active, s.webgpu)),
      h('h3', {}, text.settings.preset),
      choices,
      h('h3', {}, text.settings.detail),
      ...checks,
      h('p', {}, text.settings.note),
      h('div', { class: 'row' }, apply),
    ]
  }

  private controlSettings() {
    const t = text.settings.controls
    const setup = this.state!.controls
    const box = h('div', { class: 'controls' })
    const put = (p: Partial<ControlValues>) => {
      setup.now = { ...setup.now, ...p }
      this.handlers!.controls(setup.now)
    }
    const draw = () => {
      const looks = h('div', { class: 'looks' })
      looks.setAttribute('role', 'radiogroup')
      looks.setAttribute('aria-label', t.look)
      for (const k of ['always', 'walk', 'off'] as const) {
        const radio = h('input', { type: 'radio', name: 'look', value: k, checked: k === setup.now.look })
        radio.addEventListener('change', () => put({ look: k }))
        looks.append(h('label', {}, radio, t.looks[k]))
      }
      const rows = (Object.keys(t.sliders) as Slider[]).map((k) => {
        const [name, show] = t.sliders[k]
        const { min, max, step } = setup.ranges[k]
        const out = h('output', {}, show(setup.now[k]))
        const slider = h('input', { type: 'range', min: String(min), max: String(max), step: String(step) })
        slider.value = String(setup.now[k])
        slider.addEventListener('input', () => {
          put({ [k]: Number(slider.value) })
          out.textContent = show(setup.now[k])
        })
        return h('label', { class: 'volume' }, h('span', {}, name), slider, out)
      })
      const invert = h('input', { type: 'checkbox', checked: setup.now.invert })
      invert.addEventListener('change', () => put({ invert: invert.checked }))
      const reset = h('button', { class: 'quiet', type: 'button' }, t.reset)
      reset.addEventListener('click', () => {
        put(setup.initial)
        draw()
      })
      box.replaceChildren(
        h('h2', {}, t.title),
        h('h3', {}, t.look),
        looks,
        h('p', {}, t.lookHint),
        ...rows,
        h('label', { class: 'check' }, invert, t.invert),
        reset,
      )
    }
    draw()
    return box
  }

  private volumeSliders() {
    const v = { ...this.state!.volumes }
    const rows = (Object.keys(text.sound.volumes) as (keyof Volumes)[]).map((k) => {
      const percent = h('output', {}, `${Math.round(v[k] * 100)}%`)
      const slider = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(v[k] * 100)) })
      slider.addEventListener('input', () => {
        v[k] = Number(slider.value) / 100
        percent.textContent = `${slider.value}%`
        this.state!.volumes = { ...v }
        this.handlers!.volumes({ ...v })
      })
      return h('label', { class: 'volume' }, h('span', {}, text.sound.volumes[k]), slider, percent)
    })
    return [h('h2', {}, text.sound.title), ...rows]
  }

  private info() {
    const help = this.touch ? text.help.touch : text.help.lines
    return [
      h('h2', {}, text.info.title),
      ...(homeUrl ? [h('p', {}, h('a', { href: homeUrl }, text.info.home))] : []),
      h('h3', {}, text.help.title),
      h('ul', {}, ...help.map((t) => h('li', {}, t))),
      h('h3', {}, text.info.credits),
      h('ul', {}, ...text.info.sources.map((t) => h('li', {}, t))),
      h('p', {}, h('a', { href: dataUrl('licenses.txt'), target: '_blank', rel: 'noopener' }, text.info.licenses)),
      h('p', {}, text.info.derived),
      h(
        'ul',
        { class: 'files' },
        ...Object.entries(text.info.files).map(([f, t]) => h('li', {}, h('a', { href: dataUrl(`osm/${f}.json`), download: `${f}.json` }, t))),
      ),
    ]
  }
}
