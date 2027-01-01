// 그래픽 단계마다 처음 받는 양, GPU 메모리, 프레임 간격을 잰다. 개발 서버(npm run dev)가 떠 있어야 한다.
// 실행: node test/support/budget.mjs [--presets low,medium,high,ultra] [--webgl] [--q "time=night"]
// 휴대폰을 흉내 내는 것은 화면 크기와 배율뿐이다. 속도는 이 컴퓨터의 GPU 값이라 휴대폰의 속도를 말해 주지 않는다.
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const presets = arg('--presets', 'low,medium,high,ultra').split(',')
/** 단계마다의 예산(MB): GPU 메모리, 첫 화면 내려받기. docs/decisions.md의 표와 같은 값(최신 기기 기준) */
// 낮음의 내려받기는 처음 계획(15MB)에서 18MB로 올렸다. 실내와 먼 건물의 판이 더해져 잰 값이 16.6~17.7MB다(docs/decisions.md D13)
const BUDGET = { low: [500, 18], medium: [1200, 30], high: [2500, 60], ultra: [Infinity, 100] }
const SCREEN = {
  low: { width: 390, height: 844, dpr: 3 },
  medium: { width: 1280, height: 720, dpr: 1 },
  high: { width: 1512, height: 860, dpr: 2 },
  ultra: { width: 1728, height: 1000, dpr: 2 },
}
// 속도를 재므로 자리를 혼자 쓴다
const free = await takeSlot(true)
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--enable-precise-memory-info'],
})
let over = 0
for (const preset of presets) {
  const s = SCREEN[preset]
  const ctx = await b.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr })
  const p = await ctx.newPage()
  let bytes = 0
  let count = 0
  const files = []
  // 자료는 워커가 받는다. 워커의 요청도 이 사건으로 온다
  p.on('requestfinished', async (r) => {
    const z = await r.sizes().catch(() => null)
    if (!z) return
    bytes += z.responseBodySize
    count++
    files.push([z.responseBodySize, new URL(r.url()).pathname])
  })
  const errors = new Set()
  p.on('console', (m) => m.type() === 'error' && errors.add(m.text().slice(0, 300)))
  p.on('pageerror', (e) => errors.add('pageerror: ' + String(e).slice(0, 300)))
  await p.goto(`http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/?quality=${preset}${process.argv.includes('--webgl') ? '&webgl' : ''}&${arg('--q', '')}`)
  const ok = await p
    .waitForFunction(() => window.__kmou?.ready, null, { timeout: 90000, polling: 250 })
    .then(
      () => true,
      () => false,
    )
  await p.waitForTimeout(2500)
  const m = await p.evaluate(async () => {
    const k = window.__kmou
    const ms = []
    let last = performance.now()
    await new Promise((done) => {
      const tick = (t) => {
        ms.push(t - last)
        last = t
        if (ms.length < 150) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
    ms.sort((a, b) => a - b)
    const mem = k.renderer.info.memory
    const canvas = k.renderer.domElement
    return {
      webgpu: k.webgpu,
      gpu: (mem.total ?? 0) / 1e6,
      textures: (mem.texturesSize ?? 0) / 1e6,
      heap: (performance.memory?.usedJSHeapSize ?? 0) / 1e6,
      frame: ms[ms.length >> 1],
      slow: ms[Math.floor(ms.length * 0.95)],
      draw: `${canvas.width}x${canvas.height}`,
      ...k.info,
    }
  })
  const [gpuMax, loadMax] = BUDGET[preset]
  const mb = bytes / 1e6
  const bad = m.gpu > gpuMax || mb > loadMax || !ok
  if (bad) over++
  console.log(
    `${preset.padEnd(6)} ${m.webgpu ? 'WebGPU' : 'WebGL2'} ${s.width}x${s.height}@${s.dpr} 그림 ${m.draw}  받은 양 ${mb.toFixed(1)}MB(${count}건, 예산 ${loadMax})  GPU ${m.gpu.toFixed(0)}MB(그림 ${m.textures.toFixed(0)}, 예산 ${gpuMax})  힙 ${m.heap.toFixed(0)}MB  프레임 ${m.frame.toFixed(1)}ms(95% ${m.slow.toFixed(1)})  삼각형 ${m.triangles} 그리기 ${m.draws}  ${ok ? (bad ? '예산 초과' : '통과') : '시간 초과'}`,
  )
  files
    .sort((a, b) => b[0] - a[0])
    .slice(0, 6)
    .forEach(([n, u]) => console.log(`         ${(n / 1e6).toFixed(2)}MB ${u}`))
  ;[...errors].slice(0, 6).forEach((e) => console.log('         오류:', e))
  await ctx.close()
}
await b.close()
free()
process.exit(over ? 1 : 0)
