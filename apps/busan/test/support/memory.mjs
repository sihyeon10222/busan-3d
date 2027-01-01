// 장소를 여러 바퀴 돌며 GPU 메모리와 JS 힙이 계속 느는지 본다. 실행: node test/support/memory.mjs [--rounds 3] [--q "..."]
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const rounds = Number(arg('--rounds', 3))
const views = arg('--views', 'gw_b,gwangalli_C6,w4_nampo,seomyeon_S4,w2_bukhang,bukhang_D6,taejongdae_T1,w7_centum,gwangalli_M1,nampo_N1').split(',')
await takeSlot()
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
})
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const log = new Set()
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.add(m.text().slice(0, 300)))
p.on('pageerror', (e) => log.add('pageerror: ' + String(e).slice(0, 500)))
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${views[0]}&freeze&dpr=1&${arg('--q', '')}`)
const ready = () => p.waitForFunction(() => window.__busan?.ready, null, { timeout: 60000, polling: 100 }).catch(() => log.add('시간 초과'))
await ready()
for (let r = 0; r < rounds; r++) {
  const row = []
  for (const v of views) {
    await p.evaluate((id) => {
      window.__busan.ready = false
      window.__busan.go(id)
    }, v)
    await p.waitForTimeout(400)
    await ready()
    row.push(
      await p.evaluate(() => {
        gc()
        const m = window.__busan.renderer.info.memory
        return {
          gpu: Math.round((m.total ?? 0) / 1e6),
          tex: Math.round((m.texturesSize ?? 0) / 1e6),
          geo: m.geometries,
          heap: Math.round(performance.memory.usedJSHeapSize / 1e6),
        }
      }),
    )
  }
  const m = await p.evaluate(() => ({ ...window.__busan.renderer.info.memory }))
  console.log(
    `${r + 1}바퀴 정점 ${(m.attributesSize / 1e6).toFixed(0)}MB(${m.attributes}) 색인 ${(m.indexAttributesSize / 1e6).toFixed(0)}MB 그림 ${(m.texturesSize / 1e6).toFixed(0)}MB(${m.textures}) 형상 ${m.geometries} 균일값 ${m.uniformBuffers}`,
  )
  console.log(`${r + 1}바퀴 GPU/힙(MB)`, row.map((x, i) => `${views[i]} ${x.gpu}/${x.heap}`).join('  '))
}
console.log('마지막', await p.evaluate(() => JSON.stringify(window.__busan.renderer.info.memory)))
;[...log].slice(0, 12).forEach((l) => console.log('  ', l))
await b.close()
process.exit(0)
