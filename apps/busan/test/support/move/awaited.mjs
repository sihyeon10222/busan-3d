// 투어가 구역 곁을 지나는 동안 "도착을 기다림"이 켜지는 프레임을 센다. 켜진 채로 있으면 타일을 둘씩만 받고 이동이 늘어진다.
// 실행: node awaited.mjs [--q "tier=0"] [--parts 4,5,6,7,8,9,13] [--sec 12]
import { arg, collect, launch, opened, takeSlot, URL0 } from './lib.mjs'

const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })
const log = collect(p)
await p.goto(`${URL0}?${arg('--q', 'tier=0')}`)
await opened(p)
await p.waitForTimeout(5000)
await p.evaluate(async () => {
  const T = await import('/src/features/tour/index.ts')
  window.__path = new T.TourPath(await fetch('/data/tour.json').then((r) => r.json()))
  const b = window.__busan
  const c = (window.__aw = { frames: 0, on: 0 })
  const draw = b.post.pipeline.render.bind(b.post.pipeline)
  b.post.pipeline.render = () => {
    draw()
    if (b.director.mode !== 'tour') return
    c.frames++
    if (b.features.some((f) => f.awaited?.())) c.on++
  }
})
for (const i of arg('--parts', '4,5,6,7,8,9,10,13').split(',').map(Number)) {
  const name = await p.evaluate((i) => {
    Object.assign(window.__aw, { frames: 0, on: 0 })
    window.__busan.director.startTour(window.__path, window.__path.parts[i].start)
    return window.__path.parts[i].name
  }, i)
  await p.waitForTimeout(Number(arg('--sec', 12)) * 1000)
  console.log(name, JSON.stringify(await p.evaluate(() => window.__aw)))
}
log()
await b.close()
free()
