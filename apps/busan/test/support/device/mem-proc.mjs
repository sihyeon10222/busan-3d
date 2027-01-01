// 화각마다 크롬을 새로 띄워 GPU 프로세스와 렌더러 프로세스의 물리 메모리(footprint)를 잰다.
// 실행: node mem-proc.mjs gw_b,seomyeon_S4 [--q "webgl"] [--size 1280x720] [--dpr 1] [--settle 8000] [--live] [--top 30]
import { arg, collect, footprints, launch, MARK, takeSlot, tally, URL0, waitOpened, waitReady } from './lib.mjs'
import { LEDGER, SNAP } from './page-side.mjs'

const views = process.argv[2].split(',')
const q = arg('--q', '')
const live = process.argv.includes('--live')
const [width, height] = arg('--size', '1280x720').split('x').map(Number)
for (const v of views) {
  const free = await takeSlot()
  const b = await launch(['--js-flags=--expose-gc', '--enable-precise-memory-info', MARK])
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 1)) })
  const log = collect(p)
  await p.addInitScript(LEDGER)
  const t0 = Date.now()
  await p.goto(live ? `${URL0}?view=${v}&${q}` : `${URL0}?view=${v}&freeze&dpr=1&${q}`)
  const ok = live ? await waitOpened(p) : await waitReady(p)
  const sec = (Date.now() - t0) / 1000
  const at0 = footprints()
  await p.waitForTimeout(Number(arg('--settle', 8000)))
  const s = await p.evaluate(`${SNAP}(40)`)
  console.log(JSON.stringify({ view: v, q, live, ok, sec, procAtReady: at0, proc: footprints(), ...s }))
  const top = Number(arg('--top', 0))
  if (top) (await p.evaluate((n) => window.__ledger?.report?.(n).top ?? [], top)).forEach((l) => console.log('    ', l))
  tally(log)
    .slice(0, 8)
    .forEach((l) => console.log('   !', l))
  await b.close()
  free()
}
