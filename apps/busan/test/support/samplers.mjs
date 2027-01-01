// 재질마다 화소 단계에 묶인 그림(표본기) 수를 센다. 16장을 넘으면 WebGL2와 WebGPU 기본 한도 기기에서 그 재질이 그려지지 않는다.
// 실행: node test/support/samplers.mjs <화각,화각> [--q "time=night&overlay=_v2/facade"] [--min 12]   넘는 재질이 있으면 실패로 끝난다
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const LIMIT = 16
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const views = process.argv[2].split(',')
const min = Number(arg('--min', 12))
const count = () => {
  const rows = new Map()
  for (const ro of window.__busan.renderer._objects?._renderObjects ?? []) {
    let groups
    try {
      groups = ro.getBindings()
    } catch {
      continue
    }
    let n = 0
    for (const g of groups) for (const b of g.bindings) if (b.isSampledTexture && b.visibility & 2) n++
    const name = ro.material.name || ro.material.constructor.name
    rows.set(name, Math.max(rows.get(name) ?? 0, n))
  }
  return [...rows]
}
const free = await takeSlot()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const most = new Map()
for (const v of views) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  p.on('pageerror', (e) => console.log('pageerror: ' + String(e).slice(0, 400)))
  await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${v}&freeze&dpr=1&${arg('--q', '')}`)
  await p.waitForFunction(() => window.__busan?.ready, null, { timeout: 70000, polling: 250 }).catch(() => console.log(v, '시간 초과'))
  await p.waitForTimeout(1500)
  for (const [name, n] of await p.evaluate(count)) most.set(name, Math.max(most.get(name) ?? 0, n))
  await p.close()
}
await browser.close()
free()
const list = [...most].sort((a, b) => b[1] - a[1])
for (const [name, n] of list) if (n >= min) console.log(String(n).padStart(3), n > LIMIT ? '넘음' : '    ', name)
const over = list.filter(([, n]) => n > LIMIT)
console.log(over.length ? `${LIMIT}장을 넘는 재질 ${over.length}개` : `모든 재질이 ${LIMIT}장 이하(가장 많은 것 ${list[0]?.[1] ?? 0}장)`)
process.exit(over.length ? 1 : 0)
