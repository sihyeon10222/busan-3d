// 실제로 쓰는 조건(레티나 창, 자동 화질, 수직 동기)으로 투어를 끝까지 돌고 장소에 머물며 프레임 간격과 화질 단계, GPU 메모리를 적는다.
// 실행: node test/support/live.mjs [--size 1512x860] [--dpr 2] [--stay 20] [--q "time=night"] [--notour]   (모든 자리를 혼자 쓴다)
import { loadavg } from 'node:os'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const [width, height] = arg('--size', '1512x860').split('x').map(Number)
const stay = Number(arg('--stay', 20)) * 1000
await takeSlot(true)
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 2)) })
const log = new Set()
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.add(m.text().slice(0, 240)))
p.on('pageerror', (e) => log.add('pageerror: ' + String(e).slice(0, 300)))
await p.goto(`http://127.0.0.1:${arg('--port', process.env.BUSAN_PORT ?? 5178)}/?${arg('--q', '')}`)
await p.waitForFunction(() => window.__busan?.opened, null, { timeout: 120000, polling: 100 })
await p.waitForTimeout(8000)
console.log('부하', loadavg()[0].toFixed(1), '창', `${width}x${height}`)
await p.evaluate(() => {
  window.__log = []
  let last = performance.now()
  const f = (now) => {
    window.__log.push([now - last, window.__busan.governor.level])
    last = now
    requestAnimationFrame(f)
  }
  requestAnimationFrame(f)
})
const report = async (name) => {
  const r = await p.evaluate(() => {
    const l = window.__log.splice(0)
    const ms = l.map((x) => x[0]).sort((x, y) => x - y)
    const levels = {}
    for (const [d, k] of l) levels[k] = (levels[k] ?? 0) + d
    const { renderer } = window.__busan
    return {
      mid: ms[ms.length >> 1],
      p95: ms[Math.floor(ms.length * 0.95)],
      max: ms.at(-1),
      slow: ms.filter((x) => x > 50).length,
      fps: (1000 * ms.length) / ms.reduce((x, y) => x + y, 0),
      levels,
      ratio: renderer.getPixelRatio(),
      mb: renderer.info.memory.total / 1e6,
    }
  })
  const total = Object.values(r.levels).reduce((x, y) => x + y, 0)
  const levels = Object.entries(r.levels).map(([k, v]) => `${k}단계 ${Math.round((v / total) * 100)}%`)
  console.log(
    `${name}: 초당 ${r.fps.toFixed(0)}장, 가운데 ${r.mid.toFixed(1)}ms, 95% ${r.p95.toFixed(1)}ms, 최대 ${r.max.toFixed(0)}ms, 50ms 넘음 ${r.slow}번, ${levels.join(' ')}, 배율 ${r.ratio.toFixed(2)}, GPU ${r.mb.toFixed(0)}MB`,
  )
}
const click = async (name) => {
  await p.mouse.move(600 + Math.random() * 40, 300)
  await p.getByRole('button', { name, exact: true }).click()
}
if (!process.argv.includes('--notour')) {
  await click('자동 비행')
  await p.waitForFunction(() => window.__busan.director.mode === 'tour', null, { timeout: 20000 })
  await report('투어로 이동')
  // 구간을 더한 경로는 210초보다 길다
  const seconds = await p.evaluate(() => window.__busan.director.player.path.duration)
  await p.waitForFunction(() => !window.__busan.director.touring, null, { timeout: (seconds + 50) * 1000, polling: 500 })
  await report('투어')
}
await click('장소')
for (const id of arg('--places', 'seomyeon_S4,nampo_C5,gwangalli_C6,bukhang_C4,taejongdae_T5,w4_nampo').split(',')) {
  await p.mouse.move(300, 300)
  // 접힌 묶음 안의 장소도 누를 수 있게 단추의 click을 바로 부른다
  await p.evaluate((id) => document.querySelector(`[data-place="${id}"]`).click(), id)
  await p.waitForTimeout(500)
  await p.waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 20000 })
  await report(`${id} 이동`)
  await p.waitForTimeout(stay)
  await report(`${id} 머묾`)
}
;[...log].slice(0, 10).forEach((l) => console.log('  !', l))
await b.close()
process.exit(0)
