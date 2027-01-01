// 투어의 모든 구간을 건너뛰고 장소를 오가며, 화면에 드는 땅 타일 가운데 비어 있는 것을 프레임마다 센다.
// 실행: node holes.mjs <이름> [--q "tier=3"] [--mbps 20] [--size 1512x860] [--parts 0,6,12] [--places a,b] [--stay 3500] [--shots]
//   empty: 제 형상이 그려지지 않는 땅 타일(앞 건물에 가려 일부러 끈 것은 뺀다). bare: 그 자리에 밑그림(낮은 판)도 없는 것
import { writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { arg, collect, flag, launch, opened, SHOTS, TAG, slowServer, takeSlot, URL0, WATCH, WORK } from './lib.mjs'

const name = process.argv[2]
const q = arg('--q', '')
const [width, height] = arg('--size', '1512x860').split('x').map(Number)
const PLACES = 'haeundae_sky,sasang_sky,seomyeon_S4,songdo_sky,yeonsan_sky,nampo_C5,centum_sky,gamcheon_sky,gwangalli_C6,taejongdae_T5,w1_all,choryang_alley'
const places = arg('--places', PLACES).split(',').filter(Boolean)
const stay = Number(arg('--stay', 3500))

const COUNT = `(async () => {
  const b = window.__busan
  const { cover } = await import('/src/shared/scene/cover-test.ts')
  const { viewPose } = await import('/src/app/view.ts')
  const T = await import('/src/features/tour/index.ts')
  window.__kit = { viewPose, T }
  const rows = (window.__rows = [])
  const V = b.camera.position.constructor
  const mat = b.camera.matrixWorld.constructor
  const box = (t) => { const g = t.group; if (g && !t.__box) t.__box = 1; return [t.x, 0, t.z - 1000, t.x + 1000, 60, t.z] }
  const planes = () => {
    const m = new mat().multiplyMatrices(b.camera.projectionMatrix, b.camera.matrixWorldInverse).elements
    const row = (i) => [m[i], m[i + 4], m[i + 8], m[i + 12]]
    const [x, y, , w] = [row(0), row(1), row(2), row(3)]
    return [w.map((v, i) => v + x[i]), w.map((v, i) => v - x[i]), w.map((v, i) => v + y[i]), w.map((v, i) => v - y[i])]
  }
  const seen = (ps, k) => ps.every((p) => p[0] * (p[0] > 0 ? k[3] : k[0]) + p[1] * (p[1] > 0 ? k[4] : k[1]) + p[2] * (p[2] > 0 ? k[5] : k[2]) + p[3] > 0)
  const { pipeline } = b.post
  const draw = pipeline.render.bind(pipeline)
  let last = performance.now(), up = window.__up.mb
  pipeline.render = () => {
    draw()
    const now = performance.now()
    const ps = planes()
    let empty = 0, bare = 0, land = 0
    for (const t of b.streamer.tiles) {
      if (!t.land || !seen(ps, box(t))) continue
      land++
      // 올리는 중(warming)인 형상은 묶음이 켜져 있어도 메시가 꺼져 있다. 옛 형상(prior)이 서 있으면 비지 않은 것이다
      if ((t.group?.visible && !t.warming) || t.prior?.visible || (t.group && cover.hidden(t.id))) continue
      empty++
      if (!t.base?.visible) bare++
    }
    rows.push({ t: now, ms: now - last, up: window.__up.mb - up, land, empty, bare, mode: b.director.mode })
    last = now
    up = window.__up.mb
  }
})()`

const net = Number(arg('--mbps', 0))
const slow = net ? await slowServer(net) : null
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({
  viewport: { width, height },
  deviceScaleFactor: Number(arg('--dpr', 1)),
  ...(flag('--mobile') ? { isMobile: true, hasTouch: true } : {}),
})
const log = collect(p)
await p.addInitScript(WATCH)
const t0 = Date.now()
await p.goto(`${slow?.url ?? URL0}${q ? '?' + q : ''}`)
await opened(p)
console.log(name, '열림', ((Date.now() - t0) / 1000).toFixed(1), '초, 부하', loadavg()[0].toFixed(0))
await p.waitForTimeout(Number(arg('--settle', 9000)))
await p.evaluate(COUNT)
await p.evaluate(async () => {
  const d = await fetch('/data/tour.json').then((r) => r.json())
  window.__path = new window.__kit.T.TourPath(d)
})
const parts =
  arg('--parts', '') === 'none'
    ? []
    : arg('--parts', '')
      ? arg('--parts', '').split(',').map(Number)
      : await p.evaluate(() => window.__path.parts.map((_, i) => i))
const out = []
const leg = async (id, go, a) => {
  await p.evaluate(() => (window.__rows.length = 0))
  await p.evaluate(go, a)
  if (flag('--shots'))
    for (const at of [700, 1000, 1000]) {
      await p.waitForTimeout(at)
      await p.screenshot({ path: join(SHOTS, `${TAG}${name}_${id}_${at}_${Math.round(performance.now())}.png`) })
    }
  await p.waitForTimeout(stay)
  // 옮겨 가는 것이 끝나고 2초 뒤까지 본다
  await p.waitForFunction(() => window.__busan.director.mode !== 'travel', null, { timeout: 30000 }).catch(() => 0)
  const rows = await p.evaluate(() => window.__rows.slice())
  const trip = rows.filter((r) => r.mode === 'travel')
  const max = (k) => Math.max(0, ...rows.map((r) => r[k]))
  const r = {
    id,
    empty: max('empty'),
    emptyFrames: rows.filter((r) => r.empty).length,
    bare: max('bare'),
    bareFrames: rows.filter((r) => r.bare).length,
    frames: rows.length,
    travelSec: trip.length ? Number(((trip.at(-1).t - trip[0].t) / 1000).toFixed(2)) : 0,
    over50: rows.slice(1).filter((r) => r.ms > 50).length,
    maxMs: Math.round(Math.max(...rows.slice(1).map((r) => r.ms))),
    maxUp: Math.round(max('up')),
  }
  out.push(r)
  console.log(JSON.stringify(r))
}
for (const i of parts) await leg(`tour${i}`, (i) => window.__busan.director.startTour(window.__path, window.__path.parts[i].start), i)
await p.evaluate(() => window.__busan.director.touring && window.__busan.director.endTour())
for (const v of places)
  await leg(
    v,
    async (id) => {
      const v = (await fetch('/data/views.json').then((r) => r.json())).find((x) => x.id === id)
      window.__busan.director.moveTo(window.__kit.viewPose(v))
    },
    v,
  )
const sum = (k) => out.reduce((s, r) => s + r[k], 0)
const total = {
  legs: out.length,
  legsEmpty: out.filter((r) => r.empty).length,
  emptyMax: Math.max(...out.map((r) => r.empty)),
  emptyFrames: sum('emptyFrames'),
  legsBare: out.filter((r) => r.bare).length,
  bareMax: Math.max(...out.map((r) => r.bare)),
  bareFrames: sum('bareFrames'),
  frames: sum('frames'),
  over50: sum('over50'),
  maxMs: Math.max(...out.map((r) => r.maxMs)),
  maxUp: Math.max(...out.map((r) => r.maxUp)),
  travelSec: Number(sum('travelSec').toFixed(1)),
  load: Math.round(loadavg()[0]),
}
console.log('합', JSON.stringify(total))
writeFileSync(join(WORK, `holes_${name}.json`), JSON.stringify({ q, net, total, out }, null, 1))
log()
await b.close()
free()
slow?.close()
