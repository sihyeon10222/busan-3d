// 화질 단계(0~4)마다 그리는 화소 수, 삼각형 수, GPU 시간, 메모리를 잰다. freeze와 dpr을 붙이지 않아야 단계가 실제로 걸린다.
// 실행: node levels.mjs gw_b,seomyeon_S4 [--size 1512x860] [--dpr 2] [--q "webgl"] [--mobile] [--alone]
import { loadavg } from 'node:os'
import { arg, collect, footprints, launch, MARK, takeSlot, tally, URL0, waitOpened } from './lib.mjs'
import { LEDGER, SNAP } from './page-side.mjs'

const views = process.argv[2].split(',')
const q = arg('--q', '')
const [width, height] = arg('--size', '1512x860').split('x').map(Number)
const dpr = Number(arg('--dpr', 2))
const mobile = process.argv.includes('--mobile')
const free = await takeSlot(process.argv.includes('--alone'))
console.log('부하', loadavg()[0].toFixed(1), `${width}x${height}@${dpr}`, mobile ? '모바일' : '', q)
for (const v of views) {
  const b = await launch(['--js-flags=--expose-gc', '--enable-precise-memory-info', MARK])
  const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile })
  const p = await ctx.newPage()
  const log = collect(p)
  await p.addInitScript(LEDGER)
  const t0 = Date.now()
  await p.goto(`${URL0}?view=${v}&quality=high&perf&${q}`)
  const ok = await waitOpened(p)
  console.log(v, ok ? '열림' : '시간 초과', ((Date.now() - t0) / 1000).toFixed(1) + '초')
  for (let n = 0; n < 5; n++) {
    await p.evaluate((n) => {
      const b = window.__busan
      b.governor.level = n
      b.governor.locked = true
      b.ready = false
      b.applyLevel()
    }, n)
    await p.waitForTimeout(2500)
    await p.waitForFunction(() => window.__busan.ready, null, { timeout: 40000, polling: 200 }).catch(() => console.log('  준비 시간 초과'))
    await p.evaluate(() => (window.__busan.gpuSamples.length = 0))
    await p.waitForTimeout(4000)
    const s = await p.evaluate(`${SNAP}(60)`)
    const g = await p.evaluate(() => {
      const a = [...window.__busan.gpuSamples].sort((x, y) => x - y)
      return { med: a[a.length >> 1], p90: a[Math.floor(a.length * 0.9)], n: a.length }
    })
    console.log(JSON.stringify({ view: v, n, gpuMs: g, proc: footprints(), ...s }))
  }
  tally(log)
    .slice(0, 8)
    .forEach((l) => console.log('   !', l))
  await b.close()
}
free()
