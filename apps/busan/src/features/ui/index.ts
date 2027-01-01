import type { PerspectiveCamera } from 'three/webgpu'
import './lib/ui.css'
import { createBearing } from './lib/bearing'
import { createControlSettings, type ControlValues, type SliderRanges } from './lib/control-settings'
import { createChart } from './lib/city-chart'
import { button, el, setText } from './lib/dom'
import { createJoystick } from './lib/joystick'
import { createLoadBadge } from './lib/load-badge'
import { createLoading, type LoadProgress } from './lib/loading'
import { placeText, text, tourText, type QualityMode, type TimeId } from './lib/messages'
import { createFatal, createNotice, type FatalKind } from './lib/notice'
import { Panels } from './lib/panels'
import { createPlaceList } from './lib/place-list'
import { KEY_PLACES, toPlaces, type Bearing, type UiPlace } from './lib/places'
import { helpContent, infoContent } from './lib/reading'
import { createSettings, type QualityView } from './lib/settings'
import { createTimeControl } from './lib/time-control'
import { createTourBar, type TourView } from './lib/tour-bar'

export { horizonAt, type LoadProgress, type LoadStep } from './lib/loading'
export type { QualityMode, TimeId } from './lib/messages'
export type { FatalKind } from './lib/notice'
export type { QualityView } from './lib/settings'
export type { TourView } from './lib/tour-bar'

export interface UiHandlers {
  go(id: string): void
  flyOver(x: number, z: number): void
  time(t: TimeId): void
  walk(): void
  quality(m: QualityMode): void
  /** 화면 조이스틱의 기울기(-1~1)와 오르내림 단추(-1, 0, 1) */
  stick(right: number, forward: number): void
  lift(v: number): void
  /** toggle은 투어 중이 아니면 처음부터 시작한다 */
  tour: { toggle(): void; stop(): void; skip(part: number): void }
}

export interface FrameStats {
  fps: number
  ms: number
  a: number
  c: number
}

const IDLE_MOUSE = 4000
const IDLE_TOUCH = 9000

/** 화면의 모든 글자와 단추. 도시를 모르고, 일어난 일만 handlers로 알린다. */
export class Ui {
  private handlers?: UiHandlers
  private loadingView = createLoading()
  private notices = createNotice()
  private badge = createLoadBadge()
  private panels = new Panels()
  private title = el('div', { class: 'title', attrs: { 'aria-live': 'polite' } })
  private fps = el('output', { class: 'fps', attrs: { hidden: true } })
  private list = createPlaceList((id) => this.pick(id))
  private chart = createChart(
    (x, z) => this.handlers?.flyOver(x, z),
    (region, place) => {
      this.list.reveal(region)
      this.pick(place)
    },
  )
  private all: UiPlace[] = []
  private time = createTimeControl((t) => {
    this.time.show(t)
    this.handlers?.time(t)
  })
  private bearing = createBearing((b) => this.toBearing(b))
  private tour = createTourBar({ toggle: () => this.handlers?.tour.toggle(), stop: () => this.handlers?.tour.stop(), skip: (i) => this.handlers?.tour.skip(i) })
  private settings = createSettings({ quality: (m) => this.handlers?.quality(m), fps: (v) => this.showFps(v) })
  private pad = createJoystick({ move: (x, y) => this.handlers?.stick(x, y), lift: (v) => this.handlers?.lift(v) })
  private walkButton = button(text.controls.walk, () => this.handlers?.walk(), { class: 'plate__button', attrs: { 'aria-pressed': 'false' } })
  private tourButton = button(text.controls.tour, () => this.handlers?.tour.toggle(), { class: 'plate__button' })
  private controlBox = el('div')
  private togetherBox = el('div')
  private aim = el('div', { class: 'aim', attrs: { hidden: true } }, el('p', { text: text.looking }))
  private lookingNow = false
  private root: HTMLElement
  private idleAt = 0
  private titleTimer = 0
  private opened = false
  private touch = false

  constructor(host: HTMLElement) {
    const p = this.panels
    p.add(
      'places',
      text.places.heading,
      el('div', { class: 'chart__frame' }, this.chart.root, el('p', { class: 'hint', text: text.places.chartHint })),
      this.list.root,
    )
    p.add('together', text.together.heading, this.togetherBox)
    p.add('settings', text.settings.heading, this.controlBox, ...this.settings.content)
    p.add('help', text.help.heading, ...helpContent())
    p.add('info', text.info.heading, ...infoContent())
    p.onChange = (name) => {
      this.root.dataset.panel = name ?? ''
      this.wake()
    }
    const plate = el(
      'nav',
      { class: 'plate' },
      this.bearing.root,
      this.tour.root,
      el(
        'div',
        { class: 'plate__row' },
        el('div', { class: 'plate__group' }, p.opener('places', text.controls.places), this.tourButton, this.walkButton),
        this.time.root,
        el(
          'div',
          { class: 'plate__group plate__group--end' },
          p.opener('together', text.controls.together),
          p.opener('settings', text.controls.settings),
          p.opener('help', text.controls.help),
          p.opener('info', text.controls.info),
        ),
      ),
    )
    const chrome = el('div', { class: 'chrome', attrs: { inert: true } }, plate, p.root)
    // 좁은 화면에서는 짧은 표기를 보인다(ui.css). 낭독기는 긴 쪽을 읽는다
    const pair = (long: string, short: string) => [
      el('span', { class: 'credit__long', text: long }),
      el('span', { class: 'credit__short', text: short, attrs: { 'aria-hidden': true } }),
    ]
    const more = button('', () => {
      this.wake()
      p.open('info')
    })
    more.append(...pair(text.credit.more, text.credit.moreShort))
    const credit = el(
      'div',
      { class: 'credit' },
      el('a', { attrs: { href: text.credit.osmUrl, target: '_blank', rel: 'noreferrer' } }, ...pair(text.credit.osm, text.credit.osmShort)),
      more,
    )
    this.root = el(
      'div',
      { class: 'ui', attrs: { 'data-ui': true } },
      this.title,
      this.pad.root,
      this.aim,
      chrome,
      credit,
      this.fps,
      this.notices.root,
      this.badge.root,
      this.loadingView.root,
    )
    host.append(this.root)
    this.listen()
  }

  private listen() {
    const wake = (e: Event) => {
      // 커서를 가둔 동안 마우스는 시점이다. 판을 깨우면 도시를 내내 가린다
      if (this.lookingNow) return
      if (e instanceof PointerEvent) this.touch = e.pointerType === 'touch'
      // 조이스틱으로 움직이는 동안에는 판을 깨우지 않는다. 도시를 가린다
      if (e.target instanceof Element && e.target.closest('.pad')) return
      this.wake()
    }
    for (const k of ['pointermove', 'pointerdown', 'focusin'] as const) window.addEventListener(k, wake, { passive: true })
    // 가려진 단추에는 초점이 가지 못하므로 Tab을 누르면 먼저 보이게 한다. 움직이는 키로는 깨우지 않는다
    window.addEventListener('keydown', (e) => e.key === 'Tab' && this.wake())
    // 휴대폰에서 창을 돌리거나 크기를 바꾸면 이름표 너비를 다시 잰다
    window.addEventListener('resize', () => this.bearing.measure())
    // iOS Safari는 touch-action과 상관없이 두 손가락 벌리기로 페이지를 확대한다. 도시는 캔버스가 직접 받는다
    document.addEventListener('gesturestart', (e) => e.preventDefault())
  }

  /** 도시가 그려지는 판에 이름을 붙인다(화면 낭독기용). */
  describe(canvas: HTMLCanvasElement) {
    canvas.setAttribute('role', 'application')
    canvas.setAttribute('aria-label', text.canvas)
  }

  bind(h: UiHandlers) {
    this.handlers = h
  }

  /** 1~9, Esc처럼 화면이 뜻을 아는 키. 처리했으면 true. */
  key(e: KeyboardEvent) {
    if (e.code === 'Escape') return this.panels.close()
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)
    if (n) this.handlers?.go(KEY_PLACES[Number(n[1]) - 1])
    else if (e.code === 'KeyH' || e.key === '?') this.panels.toggle('help')
    else if (e.code === 'KeyP') this.showFps(this.fps.hidden === true)
    else if (e.code === 'KeyF') this.handlers?.walk()
    else if (e.code === 'KeyT') this.handlers?.tour.toggle()
    else return false
    return true
  }

  /** 조작 설정의 지금 값, 처음 값, 범위를 받아 설정 창에 놓는다 */
  controls(now: ControlValues, initial: ControlValues, ranges: SliderRanges, change: (v: ControlValues) => void) {
    this.controlBox.replaceChildren(createControlSettings(now, initial, ranges, change))
  }

  /** 함께 보기 창에 놓을 것을 받는다 */
  together(content: HTMLElement) {
    this.togetherBox.replaceChildren(content)
  }

  /** 마우스만 움직여 둘러보는 동안 가운데에 점을 찍고 판을 내린다 */
  looking(on: boolean) {
    this.lookingNow = on
    this.aim.hidden = !on
    if (on) {
      this.panels.close()
      this.idleAt = 0
    } else this.wake()
  }

  loading(p: LoadProgress) {
    this.loadingView.update(p)
  }

  horizon(at: number) {
    this.loadingView.horizon(at)
  }

  /** 안개를 걷고 조작 화면을 켠다. */
  open() {
    this.opened = true
    this.loadingView.lift()
    this.root.querySelector('.chrome')!.removeAttribute('inert')
    this.root.classList.add('ui--open')
    this.wake()
  }

  places(views: Parameters<typeof toPlaces>[0], groundAt: (x: number, z: number) => number) {
    this.all = toPlaces(views)
    this.list.fill(this.all)
    this.chart.draw(groundAt, this.all)
  }

  private pick(id: string) {
    // 넓은 화면에서는 이어서 둘러보도록 열어 두고, 좁으면 도시를 가리지 않게 닫는다
    if (innerWidth < 900) this.panels.close()
    this.handlers?.go(id)
  }

  private toBearing(b: Bearing) {
    if (b.place) this.handlers?.go(b.place)
    else this.handlers?.flyOver(b.x, b.z)
  }

  /** 장소에 왔을 때의 이름. 몇 초 뒤 스스로 사라진다. */
  place(id: string | null) {
    this.list.mark(id)
    // 화면 문구에 없는 장소(도시 전역의 새 장소)는 목록의 이름과 설명을 쓴다
    const p = id ? this.all.find((x) => x.id === id) : undefined
    const t = (id && placeText[id]) || (p && [p.name, p.line])
    if (t) this.caption(t[0], t[1])
    else this.caption('', '')
  }

  private caption(name: string, line: string) {
    clearTimeout(this.titleTimer)
    if (!name) {
      this.title.classList.remove('title--on')
      return
    }
    this.title.replaceChildren(el('p', { class: 'title__name', text: name }), el('p', { class: 'title__line', text: line }))
    this.title.classList.add('title--on')
    this.titleTimer = window.setTimeout(() => this.title.classList.remove('title--on'), 6500)
  }

  timeIs(t: TimeId) {
    this.time.show(t)
  }

  walking(on: boolean, quiet = false) {
    this.walkButton.setAttribute('aria-pressed', String(on))
    // 걷기를 시작하면 창이 화면의 왼쪽 셋에 하나를 내내 가린다
    if (on) this.panels.close()
    // 걷는 동안에는 오르내림 단추를 감춘다
    this.root.classList.toggle('ui--walking', on)
    if (!quiet) this.say(on ? (matchMedia('(pointer: coarse)').matches ? text.walk.onTouch : text.walk.on) : text.walk.off)
  }

  /** 날아가는 대신 안개로 덮었다가 도착지에서 걷는다(움직임을 줄이라는 설정). */
  veil(jump: () => void) {
    void this.mist().then(jump)
  }

  /** 화면을 안개로 덮고, 다 덮였을 때 끝난다. 그 뒤의 일이 그려질 틈을 준 다음 스스로 걷힌다 */
  async mist() {
    const v = el('div', { class: 'veil' })
    this.root.prepend(v)
    requestAnimationFrame(() => v.classList.add('veil--on'))
    await new Promise((r) => setTimeout(r, 280))
    setTimeout(() => v.classList.remove('veil--on'), 500)
    setTimeout(() => v.remove(), 900)
  }

  /** 도착할 거리를 아직 받고 있어 하늘에 머무는 동안의 한 줄. 왜 내려가지 않는지 모르면 멈춘 것처럼 보인다 */
  arriving(on: boolean) {
    if (on) this.notices.hold(text.notice.arriving)
    else this.notices.release()
  }

  noWalk() {
    this.say(text.walk.water)
  }

  tourParts(parts: { name: string; start: number; end: number }[]) {
    this.tour.parts(parts)
  }

  /** 투어가 도는 동안 방향 표시줄 자리에 진행 줄을 보인다. null이면 투어가 아니다. */
  touring(v: TourView | null) {
    if (v && !this.root.classList.contains('ui--tour')) this.panels.close()
    this.root.classList.toggle('ui--tour', !!v)
    this.tourButton.setAttribute('aria-pressed', String(!!v))
    if (v) this.tour.update(v)
  }

  tourCaption(part: string) {
    const t = tourText[part]
    if (t) this.caption(t.area, t.line)
  }

  quality(q: QualityView) {
    this.settings.show(q)
  }

  say(message: string, keep = false) {
    this.notices.show(message, keep)
  }

  /** 처음 온 사람에게만 한 번 보이는 한 줄. */
  hello() {
    this.say(matchMedia('(pointer: coarse)').matches ? text.hello.touch : text.hello.mouse)
  }

  webglNotice() {
    this.say(text.notice.webgl, true)
  }

  fatal(kind: FatalKind, detail: string, retry: () => void) {
    // 그래픽이 모두 막혔을 때의 내용은 three의 내부 오류라 보는 사람에게 뜻이 없다. 까닭은 이미 적혀 있다
    const f = createFatal(kind, kind === 'graphics' ? '' : detail, retry)
    this.root.append(f.root)
    this.root.querySelector('.chrome')!.setAttribute('inert', '')
    f.focus()
  }

  private showFps(v: boolean) {
    this.fps.hidden = !v
    this.settings.showFps(v)
  }

  private wake() {
    this.idleAt = performance.now() + (this.touch ? IDLE_TOUCH : IDLE_MOUSE)
    this.root.classList.remove('ui--idle')
    document.body.style.cursor = ''
  }

  /** 마우스가 판 위에 있거나 자판으로 단추를 고르는 중이면 숨기지 않는다. 자판은 손을 뗀 것을 알 수 없어 15초까지만 기다린다. */
  private held(now: number) {
    if (this.root.querySelector('.chrome :focus-visible')) return now < this.idleAt + 11000
    // 손가락으로 누른 뒤에는 :hover가 남아 있어 마우스일 때만 본다
    return !this.touch && !!this.root.querySelector('.panel:hover, .plate:hover')
  }

  /** 매 프레임. left = 아직 받거나 켜지 않은 것의 수 */
  filling(left: number, now: number) {
    this.badge.update(this.opened ? left : 0, now)
  }

  /** 매 프레임. */
  frame(camera: PerspectiveCamera, now: number) {
    const idle = this.opened && now > this.idleAt && !this.held(now)
    if (idle !== this.root.classList.contains('ui--idle')) {
      this.root.classList.toggle('ui--idle', idle)
      document.body.style.cursor = idle ? 'none' : ''
    }
    if (idle) return
    this.bearing.update(camera)
    if (this.panels.current === 'places') {
      const e = camera.matrixWorld.elements
      this.chart.update(camera.position.x, camera.position.z, (Math.atan2(-e[8], e[10]) * 180) / Math.PI)
    }
  }

  stats(s: FrameStats) {
    if (!this.fps.hidden) setText(this.fps, text.fps(s.fps, s.ms, text.fpsTiles(s.a, s.c)))
  }
}
