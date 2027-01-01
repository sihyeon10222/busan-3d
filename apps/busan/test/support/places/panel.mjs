// 장소 창을 세 크기로 열어 찍고, 권역 줄·지도의 권역 점·목록의 장소를 눌러 본다.
// 실행: BUSAN_PORT=5194 node test/support/places/panel.mjs [desktop|phone|landscape] [--q "overlay=_v2/places"] [--go gamcheon_sky]
// 결과: data/work/web/shots/places_panel_<크기>_<단계>.png 와 잰 값(JSON 한 줄)
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from '../slot.mjs'

const SIZES = {
  desktop: { width: 1512, height: 860, touch: false },
  phone: { width: 390, height: 844, touch: true },
  landscape: { width: 844, height: 390, touch: true },
}
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const name = SIZES[process.argv[2]] ? process.argv[2] : 'desktop'
const size = SIZES[name]
const go = arg('--go', 'gamcheon_sky')
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../data/work/web/shots')
mkdirSync(out, { recursive: true })
const free = await takeSlot()
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const ctx = await b.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, isMobile: size.touch, hasTouch: size.touch })
const p = await ctx.newPage()
const log = new Set()
p.on('pageerror', (e) => log.add('pageerror: ' + String(e).slice(0, 300)))
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?dpr=1&${arg('--q', '')}`)
await p.waitForFunction(() => window.__busan?.opened, null, { timeout: 120000, polling: 250 })
await p.waitForTimeout(6000)
const shot = (tag) => p.screenshot({ path: join(out, `places_panel_${name}_${tag}.png`) })
const press = (sel) => p.evaluate((s) => document.querySelector(s).click(), sel)
// 잠든 조작 화면을 깨운다
const wake = () => (size.touch ? p.touchscreen.tap(size.width / 2, 120) : p.mouse.move(size.width / 2 + Math.random() * 30, 200))
await wake()
await p.getByRole('button', { name: '장소', exact: true }).click()
await p.waitForTimeout(700)
const measure = () =>
  p.evaluate(() => {
    const body = document.querySelector('.panel--places .panel__body')
    const box = (n) => n?.getBoundingClientRect()
    const chart = document.querySelector('.chart')
    const regions = document.querySelector('.regions')
    return {
      groups: document.querySelectorAll('.places__group').length,
      open: [...document.querySelectorAll('.places__head[aria-expanded="true"]')].map((n) => n.querySelector('.places__name').textContent),
      places: document.querySelectorAll('.place').length,
      scrollHeight: body.scrollHeight,
      clientHeight: body.clientHeight,
      panel: [Math.round(box(document.querySelector('.panel--places')).width), Math.round(box(document.querySelector('.panel--places')).height)],
      chart: chart.offsetParent ? [Math.round(box(chart).width), Math.round(box(chart).height)] : null,
      spots: document.querySelectorAll('.chart__spot').length,
      names: [...document.querySelectorAll('.chart__name')].map((n) => n.textContent),
      regionsTop: Math.round(box(regions).top - box(body).top),
      chips: regions.children.length,
    }
  })
const result = { size: name, first: await measure() }
await shot('1_open')
// 권역 줄에서 감천으로
await p.locator('.regions__item', { hasText: '감천' }).click()
await p.waitForTimeout(500)
result.afterChip = await measure()
result.chipSection = await p.evaluate(() => {
  const body = document.querySelector('.panel--places .panel__body')
  const g = [...document.querySelectorAll('.places__group')].find((n) => n.getAttribute('aria-label') === '감천')
  return Math.round(g.getBoundingClientRect().top - body.getBoundingClientRect().top)
})
await shot('2_region')
// 목록에서 장소를 눌러 이동하고 도착 자막을 본다
await press(`[data-place="${go}"]`)
await p.waitForTimeout(800)
await p.waitForFunction(() => window.__busan.director.mode !== 'travel', null, { timeout: 30000, polling: 200 })
await p.waitForTimeout(1200)
result.arrived = await p.evaluate(() => ({
  pos: window.__busan.camera.position.toArray().map((n) => +n.toFixed(1)),
  title: [...document.querySelectorAll('.title p')].map((n) => n.textContent),
  titleOn: document.querySelector('.title').classList.contains('title--on'),
  current: document.querySelector('.place[aria-current]')?.dataset.place ?? null,
  panel: document.querySelector('.ui').dataset.panel,
}))
await shot('3_arrived')
// 좁은 화면에서는 장소를 고르면 창이 닫힌다. 다시 열어 지도의 권역 점을 누른다
if (result.arrived.panel !== 'places') {
  await wake()
  await p.getByRole('button', { name: '장소', exact: true }).click()
  await p.waitForTimeout(600)
}
result.reopened = await measure()
if (result.reopened.chart) {
  await p.evaluate(() => (document.querySelector('.panel--places .panel__body').scrollTop = 0))
  await p.waitForTimeout(300)
  await shot('4_chart')
  await p.getByRole('button', { name: '해운대 권역으로 가기' }).click()
  await p.waitForTimeout(800)
  await p.waitForFunction(() => window.__busan.director.mode !== 'travel', null, { timeout: 30000, polling: 200 })
  await p.waitForTimeout(1200)
  result.spot = await p.evaluate(() => ({
    title: [...document.querySelectorAll('.title p')].map((n) => n.textContent),
    current: document.querySelector('.place[aria-current]')?.dataset.place ?? null,
  }))
  await shot('5_spot')
}
console.log(JSON.stringify(result))
;[...log].forEach((l) => console.log('  !', l))
await b.close()
free()
