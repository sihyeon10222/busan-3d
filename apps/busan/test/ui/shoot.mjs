// 조작 화면을 상태별로 찍는다. 실행: node test/ui/shoot.mjs <이름> [--w 1280 --h 720] [--q "features=none"] [--touch] [--steps "<JS 배열>"]
// steps는 [["이름", async (p) => {...}], ...] 꼴의 JS(둘째 인자 opened()는 안개가 걷힐 때까지 기다린다). 없으면 불러오는 중, 첫 화면, 조작 화면을 찍는다.
// 결과: ../data/work/web/shots/<이름>_<단계>.png
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from '../support/slot.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const out = join(web, '../data/work/web/shots')
mkdirSync(out, { recursive: true })
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const name = process.argv[2]
const touch = process.argv.includes('--touch')
await takeSlot()
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const ctx = await b.newContext({
  viewport: { width: Number(arg('--w', 1280)), height: Number(arg('--h', 720)) },
  deviceScaleFactor: Number(arg('--dpr', 1)),
  hasTouch: touch,
  isMobile: touch,
  reducedMotion: process.argv.includes('--reduced') ? 'reduce' : 'no-preference',
})
const p = await ctx.newPage()
const log = new Set()
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.add(`${m.type()}: ${m.text().slice(0, 500)} ${m.location().url ?? ''}`))
p.on('pageerror', (e) => log.add('pageerror: ' + String(e.stack ?? e).slice(0, 900)))
const shot = (n) => p.screenshot({ path: join(out, `${name}_${n}.png`) })
const opened = () => p.waitForFunction(() => window.__busan?.opened, null, { timeout: 60000, polling: 100 })
const t0 = Date.now()
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?${arg('--q', 'features=none')}`)
const steps = eval(
  arg(
    '--steps',
    `[
  ['load0', async (p) => p.waitForTimeout(250)],
  ['load1', async (p) => p.waitForTimeout(900)],
  ['load2', async (p) => p.waitForTimeout(900)],
  ['lift', async (p, opened) => { await opened(); await p.waitForTimeout(900) }],
  ['open', async (p) => { await p.mouse.move(600, 300); await p.waitForTimeout(6000); await p.mouse.move(610, 300); await p.waitForTimeout(700) }],
]`,
  ),
)
for (const [n, f] of steps) {
  const r = await f(p, opened)
  console.log(n, ((Date.now() - t0) / 1000).toFixed(1) + '초', r === undefined ? '' : JSON.stringify(r))
  await shot(n)
}
;[...log].slice(0, 14).forEach((l) => console.log('   ', l))
await b.close()
