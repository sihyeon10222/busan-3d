// 화각마다 새 페이지로 열어(다른 화각의 찌꺼기 없이) GPU 메모리, JS 힙, 삼각형 수를 잰다.
// 실행: node mem-views.mjs gw_b,w4_nampo,seomyeon_S4,nampo_C5 [--q "webgl"] [--top 20] [--size 1280x720] [--dpr 1]
import { arg, collect, footprints, launch, MARK, takeSlot, tally, URL0, waitReady } from './lib.mjs'
import { LEDGER, SNAP } from './page-side.mjs'

const views = process.argv[2].split(',')
const q = arg('--q', '')
const [width, height] = arg('--size', '1280x720').split('x').map(Number)
const b = await launch(['--js-flags=--expose-gc', '--enable-precise-memory-info', MARK])
for (const v of views) {
  const free = await takeSlot()
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 1)) })
  const log = collect(p)
  await p.addInitScript(LEDGER)
  const t0 = Date.now()
  await p.goto(`${URL0}?view=${v}&freeze&dpr=1&${q}`)
  const ok = await waitReady(p)
  await p.waitForTimeout(3500) // releaseUploaded가 CPU 사본을 버릴 틈
  const s = await p.evaluate(`${SNAP}(40)`)
  const top = Number(arg('--top', 0))
  const list = top ? await p.evaluate(`window.__ledger?.report(${top}).top`) : null
  console.log(JSON.stringify({ view: v, q, ok, sec: (Date.now() - t0) / 1000, proc: footprints(), ...s }))
  if (list) list.forEach((l) => console.log('    ', l))
  tally(log)
    .slice(0, 10)
    .forEach((l) => console.log('   !', l))
  await p.close()
  free()
}
await b.close()
