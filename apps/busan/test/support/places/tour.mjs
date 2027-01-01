// 자동 비행의 길을 앱 안에서 확인한다: 전 구간의 여유 높이(앱의 지면 + 지붕 높이)를 재고, 구간마다 가운데로 건너뛰어 화면을 찍는다.
// 실행: BUSAN_PORT=5194 node test/support/places/tour.mjs [--q "overlay=_v2/places"] [--only centum,marine]
// 결과: data/work/web/shots/<--out, 기본 places>_tour_<번호>_<구간>.png 와 구간마다의 한 줄
//      [--stall] --fly와 함께: 타일 받기를 막고 40초만 난다. 늦음이 잡히는지(재는 식이 헛돌지 않는지) 보는 자리
//      [--fly] 건너뛰지 않고 처음부터 끝까지 날며(8분 34초), 화면에 드는 타일이 그 거리에 맞는 단계보다 거친 채로 있던 때를 잰다
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from '../slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const only = arg('--only', '').split(',').filter(Boolean)
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../data/work/web/shots')
mkdirSync(out, { recursive: true })
const free = await takeSlot()
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const log = new Set()
p.on('pageerror', (e) => log.add('pageerror: ' + String(e).slice(0, 300)))
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?dpr=1&${arg('--q', '')}`)
await p.waitForFunction(() => window.__busan?.opened, null, { timeout: 120000, polling: 250 })
await p.waitForTimeout(6000)
await p.mouse.move(640, 200)
await p.keyboard.press('KeyT')
await p.waitForFunction(() => window.__busan.director.mode === 'tour', null, { timeout: 30000 })
const parts = await p.evaluate(() => {
  const b = window.__busan
  const path = b.director.player.path
  const roofAt = b.director.roofAt
  return path.parts.map((part) => {
    let room = Infinity
    let at = null
    for (let t = part.start; t <= part.end; t += 0.1) {
      const q = path.poseAt(t).position
      const r = q.y - (Math.max(0, b.controls.groundAt(q.x, q.z)) + roofAt(q.x, q.z))
      if (r < room) [room, at] = [r, [Math.round(q.x), Math.round(-q.z), Math.round(q.y)]]
    }
    return { name: part.name, start: part.start, end: part.end, room: Math.round(room), at }
  })
})
console.log('구간', parts.length, '전체', parts.at(-1).end.toFixed(1) + '초', '자막 줄', await p.locator('.tourbar__area').count())
if (process.argv.includes('--fly')) {
  const stall = process.argv.includes('--stall')
  if (stall) await p.evaluate(() => (window.__busan.streamer.maxInflight = 0))
  await p.evaluate((parts) => {
    const b = window.__busan
    const rank = { a: 0, c: 1, d: 2 }
    const rows = parts.map((x) => ({
      name: x.name,
      samples: 0,
      lateA: 0,
      lateC: 0,
      blank: 0,
      seen: Infinity,
      longA: 0,
      longC: 0,
      nearest: null,
      inflight: 0,
      zones: [],
    }))
    const since = new Map()
    b.director.startTour(b.director.player.path, 0)
    window.__fly = { rows, done: false }
    const timer = setInterval(() => {
      if (b.director.mode !== 'tour') {
        if (rows[0].samples > 20) {
          clearInterval(timer)
          window.__fly.done = true
        }
        return
      }
      const now = performance.now()
      const { time } = b.director.player
      const row =
        rows[
          Math.max(
            0,
            parts.findIndex((x) => time < x.end),
          )
        ]
      const e = b.camera.position
      row.samples++
      row.inflight = Math.max(row.inflight, b.info.inflight)
      let a = 0
      let c = 0
      let seen = 0
      for (const t of b.streamer.tiles) {
        if (!t.lods) continue
        // 구역이 켜지면 제 몫의 땅을 잘라 낸 판으로 바꾼다. 켜졌는지는 그것으로 안다
        if (t.variant && !row.zones.includes(t.variant)) row.zones.push(t.variant)
        const d = Math.hypot(Math.max(t.x - e.x, 0, e.x - t.x - 1000), Math.max(t.z - 1000 - e.z, 0, e.z - t.z), Math.max(0, e.y - 60))
        const need = d < b.streamer.range.a && t.lods.includes('a') ? 'a' : d < b.streamer.range.c && t.lods.includes('c') ? 'c' : 'd'
        if (b.streamer.sight(t.id)) seen++
        if (!b.streamer.sight(t.id) || (t.shown && rank[t.shown] <= rank[need])) {
          since.delete(t.id)
          continue
        }
        if (!t.shown) row.blank++
        const held = since.get(t.id)
        if (!held || held.need !== need) since.set(t.id, { need, at: now })
        const long = (now - since.get(t.id).at) / 1000
        if (need === 'a') {
          a++
          row.longA = Math.max(row.longA, long)
        } else {
          c++
          row.longC = Math.max(row.longC, long)
        }
        if (row.nearest === null || d < row.nearest) row.nearest = Math.round(d)
      }
      row.seen = Math.min(row.seen, seen)
      if (a) row.lateA++
      if (c) row.lateC++
    }, 250)
  }, parts)
  if (stall) await p.waitForTimeout(40000)
  else await p.waitForFunction(() => window.__fly.done, null, { timeout: (parts.at(-1).end + 90) * 1000, polling: 1000 })
  for (const r of (await p.evaluate(() => window.__fly.rows)).filter((x) => x.samples))
    console.log(
      `${r.name} 표본 ${r.samples} | 화면의 타일 적어도 ${r.seen} | 가까운 단계 늦음 ${r.lateA}번(가장 길게 ${r.longA.toFixed(1)}초) | 중간 단계 늦음 ${r.lateC}번(${r.longC.toFixed(1)}초) | 빈 타일 ${r.blank} | 늦은 타일까지 가장 가까이 ${r.nearest ?? '-'}m | 받는 중 최대 ${r.inflight} | 켜진 구역 ${r.zones.join(',') || '-'}`,
    )
  parts.length = 0
}
for (const [i, part] of parts.entries()) {
  if (only.length && !only.includes(part.name)) continue
  await p.evaluate(({ start, end }) => window.__busan.director.startTour(window.__busan.director.player.path, (start + end) / 2), part)
  await p.waitForFunction(() => window.__busan.director.mode === 'tour', null, { timeout: 30000 })
  // 건너뛴 직후의 타일 받기는 실제 비행과 다르다. 3초 날아간 뒤의 상태를 본다
  await p.waitForTimeout(3000)
  const s = await p.evaluate(() => ({
    info: window.__busan.info,
    title: [...document.querySelectorAll('.title p')].map((n) => n.textContent).join(' / '),
    area: document.querySelector('.tourbar__area[aria-current]')?.textContent,
  }))
  await p.mouse.move(640 + Math.random() * 20, 200)
  await p.screenshot({ path: join(out, `${arg('--out', 'places')}_tour_${String(i + 1).padStart(2, '0')}_${part.name}.png`) })
  console.log(
    `${i + 1} ${part.name} ${(part.end - part.start).toFixed(1)}초 여유 ${part.room}m (동 ${part.at[0]}, 북 ${part.at[1]}, 해발 ${part.at[2]}) 받는 중 ${s.info.inflight} 조각 a${s.info.a} c${s.info.c} 삼각형 ${s.info.triangles} | ${s.area} | ${s.title}`,
  )
}
;[...log].forEach((l) => console.log('  !', l))
await b.close()
free()
