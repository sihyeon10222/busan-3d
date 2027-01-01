// 실제 Chrome에서 WebGPU 어댑터가 잡히는지 확인한다.
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'
await takeSlot()
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] })
const p = await b.newPage()
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/`)
await p.waitForFunction(() => document.body.textContent.includes('gpu'), null, { timeout: 20000 })
console.log(await p.evaluate(() => document.body.textContent))
await b.close()
