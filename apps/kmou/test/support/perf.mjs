// 수직 동기를 끄고 그래픽 단계마다 GPU·CPU 시간을 잰다. 모든 자리를 혼자 쓴다(slot.mjs). 다른 무거운 일이 도는 중에는 값이 흔들린다.
// 실행: node test/support/perf.mjs [--presets low,medium,high,ultra] [--size 1728x1000] [--dpr 2] [--q "lab"] [--eval "<카메라를 옮기는 JS>"]
// 그리는 화소 수는 단계의 상한(src/app/graphics.ts)에 걸린다. 결과의 "그림"이 실제로 그린 크기다.
import { loadavg } from 'node:os'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const [width, height] = arg('--size', '1728x1000').split('x').map(Number)
const free = await takeSlot(true)
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
})
console.log('부하', loadavg()[0].toFixed(1), '조건', arg('--q', '(없음)'), `${width}x${height}@${arg('--dpr', 2)}`)
for (const preset of arg('--presets', 'low,medium,high,ultra').split(',')) {
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 2)) })
  await p.goto(`http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/?freeze&perf&quality=${preset}&${arg('--q', '')}`)
  const ok = await p
    .waitForFunction(() => window.__kmou?.ready, null, { timeout: 60000, polling: 100 })
    .then(
      () => true,
      () => false,
    )
  if (arg('--eval', '')) await p.evaluate(arg('--eval', ''))
  await p.waitForTimeout(1500)
  const r = await p.evaluate(async () => {
    const d = window.__kmou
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
      cpu: cpu.sort((x, y) => x - y)[cpu.length >> 1],
      fps: ((d.frames - f0) * 1000) / (performance.now() - t0),
      tri: d.info.triangles,
      draws: d.info.draws,
      draw: `${d.renderer.domElement.width}x${d.renderer.domElement.height}`,
      webgpu: d.webgpu,
    }
  })
  console.log(
    preset.padEnd(6),
    ok ? '' : '시간 초과',
    `그림 ${r.draw} GPU ${r.gpu?.toFixed(2)}ms (90% ${r.p90?.toFixed(2)}) CPU ${r.cpu.toFixed(1)}ms ${r.fps.toFixed(0)}fps 삼각형 ${(r.tri / 1e6).toFixed(2)}M 그리기 ${r.draws} ${r.webgpu ? '' : 'WebGL2'}`,
  )
  await p.close()
}
await b.close()
free()
process.exit(0)
