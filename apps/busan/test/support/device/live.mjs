// 실제 사용자가 보는 조건(freeze, dpr 없이)으로 열어 화면과 단계를 본다.
// 실행: node live.mjs <꼬리> "<주소 뒤 질의>" [--size 1512x860] [--dpr 2] [--then seomyeon_S4]
import { join } from 'node:path'
import { arg, collect, footprints, launch, MARK, SHOTS, takeSlot, tally, URL0, waitOpened } from './lib.mjs'
import { LEDGER, SNAP } from './page-side.mjs'

const tag = process.argv[2]
const q = process.argv[3] ?? ''
const [width, height] = arg('--size', '1512x860').split('x').map(Number)
const free = await takeSlot()
const b = await launch(['--js-flags=--expose-gc', '--enable-precise-memory-info', MARK])
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 2)) })
const log = collect(p)
await p.addInitScript(LEDGER)
const t0 = Date.now()
await p.goto(`${URL0}${q ? '?' + q : ''}`)
const ok = await waitOpened(p)
const sec = (Date.now() - t0) / 1000
await p.waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 20000, polling: 200 }).catch(() => {})
await p.waitForTimeout(2500)
const fps = () =>
  p.evaluate(async () => {
    const b = window.__busan
    const f0 = b.frames,
      t0 = performance.now()
    await new Promise((r) => setTimeout(r, 3000))
    return Math.round(((b.frames - f0) * 1000) / (performance.now() - t0))
  })
const notices = () => p.evaluate(() => [...document.querySelectorAll('.ui [class*=notice]')].map((n) => n.textContent.trim()).filter(Boolean))
await p.screenshot({ path: join(SHOTS, `device_live_${tag}_first.png`) })
console.log(
  JSON.stringify({
    tag,
    q,
    ok,
    openedSec: sec,
    fps: await fps(),
    notices: await notices(),
    mode: await p.evaluate(() => window.__busan.ui && document.querySelector('.ui')?.className),
    proc: footprints(),
    ...(await p.evaluate(`${SNAP}(40)`)),
  }),
)
for (const v of arg('--then', '').split(',').filter(Boolean)) {
  await p.evaluate((v) => {
    window.__busan.ready = false
    window.__busan.go(v)
  }, v)
  await p.waitForTimeout(800)
  const ready = await p
    .waitForFunction(() => window.__busan.ready, null, { timeout: 60000, polling: 200 })
    .then(
      () => true,
      () => false,
    )
  await p.waitForTimeout(2500)
  await p.screenshot({ path: join(SHOTS, `device_live_${tag}_${v}.png`) })
  console.log(JSON.stringify({ tag, view: v, ready, fps: await fps(), proc: footprints(), ...(await p.evaluate(`${SNAP}(40)`)) }))
}
tally(log)
  .slice(0, 12)
  .forEach((l) => console.log('   !', l))
await b.close()
free()
