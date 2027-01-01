// 수직 동기를 끄고 화각마다 GPU·CPU 시간을 잰다. 모든 자리를 혼자 쓴다(slot.mjs). 다른 무거운 일이 도는 중에는 재지 않는다.
// 실행: node test/support/perf.mjs gw_b,w4_nampo [--sizes 1280x720,2560x1440] [--q "features=none"]
import { loadavg } from 'node:os'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const views = process.argv[2].split(',')
await takeSlot(true)
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
})
console.log('부하', loadavg()[0].toFixed(1), '조건', arg('--q', '(전부)'))
for (const size of arg('--sizes', '1280x720').split(',')) {
  const [width, height] = size.split('x').map(Number)
  for (const v of views) {
    const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${v}&freeze&dpr=1&perf&${arg('--q', '')}`)
    const ok = await p
      .waitForFunction(() => window.__busan?.ready, null, { timeout: 60000, polling: 100 })
      .then(
        () => true,
        () => false,
      )
    await p.waitForTimeout(1500)
    const r = await p.evaluate(async () => {
      const d = window.__busan
      d.gpuSamples.length = 0
      const cpu = []
      const t0 = performance.now()
      const f0 = d.frames
      while (performance.now() - t0 < 4500) {
        cpu.push(d.cpu)
        await new Promise((q) => setTimeout(q, 50))
      }
      const g = [...d.gpuSamples].sort((x, y) => x - y)
      return {
        gpu: g[g.length >> 1],
        p90: g[Math.floor(g.length * 0.9)],
        n: g.length,
        cpu: cpu.sort((x, y) => x - y)[cpu.length >> 1],
        fps: ((d.frames - f0) * 1000) / (performance.now() - t0),
        tri: d.info.triangles,
        draws: d.info.draws,
      }
    })
    console.log(
      size,
      v,
      ok ? '' : '시간 초과',
      `GPU ${r.gpu?.toFixed(2)}ms (90% ${r.p90?.toFixed(2)}) CPU ${r.cpu.toFixed(1)}ms ${r.fps.toFixed(0)}fps 삼각형 ${(r.tri / 1e6).toFixed(2)}M 그리기 ${r.draws}`,
    )
    await p.close()
  }
}
await b.close()
process.exit(0)
