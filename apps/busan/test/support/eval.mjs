// 화각을 띄우고 식 하나의 값을 찍는다. 실행: node test/support/eval.mjs <화각> "<JS 식>" [--q "time=night"] [--live]
// 식은 window.__busan(scene, camera, world, look, streamer, controls...)을 b로 받는다. 예: "b.world.sunDir.value.toArray()"
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const free = await takeSlot()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const p = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
p.on('pageerror', (e) => console.log('pageerror: ' + String(e).slice(0, 600)))
await p.goto(
  `http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${process.argv[2]}${process.argv.includes('--live') ? '' : '&freeze'}&dpr=1&${arg('--q', '')}`,
)
await p.waitForFunction(() => window.__busan?.ready, null, { timeout: 60000, polling: 250 }).catch(() => console.log('시간 초과'))
const out = await p.evaluate(`(async (b) => (${process.argv[3]}))(window.__busan)`)
console.log(JSON.stringify(out))
await browser.close()
free()
