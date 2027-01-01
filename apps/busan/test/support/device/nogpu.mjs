// WebGPU도 WebGL2도 없는 브라우저에서 무엇이 보이는지 찍는다. 크롬의 3D를 모두 꺼서 흉내 낸다.
// 실행: node nogpu.mjs [--size 390x844]   결과: data/work/web/shots/device2_nogpu.png
import { join } from 'node:path'
import { arg, chromium, SHOTS, takeSlot, URL0 } from './lib.mjs'

const [width, height] = arg('--size', '390x844').split('x').map(Number)
const free = await takeSlot()
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-3d-apis', '--disable-features=WebGPU'] })
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 2 })
await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }))
await p.goto(URL0)
await p.waitForTimeout(6000)
console.log(
  await p.evaluate(() => ({ gpu: !!navigator.gpu, gl: !!document.createElement('canvas').getContext('webgl2'), text: document.body.innerText.slice(0, 400) })),
)
await p.screenshot({ path: join(SHOTS, 'device2_nogpu.png') })
await b.close()
free()
