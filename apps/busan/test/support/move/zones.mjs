// 하늘에서 다섯 구역으로 옮겨 가며, 구역을 다 받은 때·켠 때·도시 타일과 자리를 바꾼 때·닿은 때를 잰다. 닿은 뒤에 건물이 바뀌면 late가 양수다.
// --mbps를 주면 구역이 켜지기까지 받은 것을 종류마다 세고(MB, 처음 요청한 때, 다 나간 때) 도착 자리 타일이 언제 왔는지도 적는다.
// 실행: node zones.mjs <이름> [--q "tier=0"] [--views a,b] [--from gw_b] [--mbps 20] [--shots]
import { writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { arg, collect, flag, launch, opened, SHOTS, TAG, slowServer, takeSlot, URL0, WORK } from './lib.mjs'

const name = process.argv[2]
const views = arg('--views', 'gwangalli_C6,seomyeon_S4,nampo_C5,bukhang_C4,taejongdae_T5').split(',')
const [width, height] = arg('--size', '1280x720').split('x').map(Number)
const net = Number(arg('--mbps', 0))
const slow = net ? await slowServer(net) : null
const free = await takeSlot()
const b = await launch()
const out = []
for (const v of views) {
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 1)) })
  const log = collect(p)
  await p.goto(`${slow?.url ?? URL0}?view=${arg('--from', 'w1_all')}&${arg('--q', '')}`)
  await opened(p)
  await p.waitForTimeout(6000)
  const t0 = performance.now()
  const before = slow?.trace.length ?? 0
  await p.evaluate(async (id) => {
    const b = window.__busan
    const { viewPose } = await import('/src/app/view.ts')
    const v = (await fetch('/data/views.json').then((r) => r.json())).find((x) => x.id === id)
    const t0 = performance.now()
    const at = (window.__at = {})
    const mark = (k) => (at[k] ??= Math.round(performance.now() - t0) / 1000)
    const { pipeline } = b.post
    const draw = pipeline.render.bind(pipeline)
    const zone = v.zone
    pipeline.render = () => {
      draw()
      // 준비하는 동안에는 이름 없는 묶음 안에 켜진 채로 들어 있다(zone-view.ts의 prepare)
      const root = b.scene.children.find((o) => o.name === `zone-${zone}`)
      if (root) mark('ready')
      if (b.streamer.tiles.some((t) => t.variant)) mark('show')
      if (root?.visible) mark('live')
      // 먼저 내려선 뒤 바뀔 때 덮는 안개
      if (document.querySelector('.veil')) mark('mist')
      // 도착 자리의 타일이 길과 가게가 있는 단계로 그려진 때
      const here = b.streamer.tiles.find((t) => v.pos[0] >= t.x && v.pos[0] < t.x + 1000 && v.pos[2] <= t.z && v.pos[2] > t.z - 1000)
      if (here?.shown === 'a' && here.sent && !here.warming) mark('street')
    }
    b.director.moveTo(viewPose(v), () => mark('arrive'))
  }, v)
  // --before: 구역이 켜진 때부터 닿을 때까지를 이어 찍는다. 위에서 본 구역의 빈 지붕이 보이는지 본다
  if (flag('--before')) {
    await p.waitForFunction(() => window.__at.live || window.__at.arrive, null, { timeout: 60000, polling: 10 })
    for (let i = 0; i < 8 && !(await p.evaluate(() => window.__at.arrive)); i++) {
      const up = await p.evaluate(() =>
        Math.round(window.__busan.camera.position.y - window.__busan.controls.groundAt(window.__busan.camera.position.x, window.__busan.camera.position.z)),
      )
      await p.screenshot({ path: join(SHOTS, `${TAG}before_${v}_${i}.png`) })
      console.log(v, i, '땅에서', up, 'm')
      await p.waitForTimeout(120)
    }
  }
  await p.waitForFunction(() => window.__at.arrive, null, { timeout: 60000, polling: 20 })
  if (flag('--shots'))
    for (const ms of arg('--at', '0,1000,1500').split(',').map(Number)) {
      await p.waitForTimeout(ms)
      await p.screenshot({ path: join(SHOTS, `${TAG}zone_${name}_${v}_${ms}.png`) })
    }
  await p.waitForFunction(() => window.__at.live, null, { timeout: 40000 }).catch(() => 0)
  const at = await p.evaluate(() => window.__at)
  const r = { v, ...at, late: at.live ? Math.round((at.live - at.arrive) * 100) / 100 : null, load: Math.round(loadavg()[0]) }
  out.push(r)
  if (slow) {
    const kinds = {}
    for (const q of slow.trace.slice(before).filter((q) => q.to && q.to - t0 < (at.live ?? 99) * 1000)) {
      const k = q.path
        .replace(/(near|far|ground|wire|pic_m|pic)_[-\d_]+/, '$1')
        .replace(/tex\/.*/, 'tex')
        .replace(/(tiles|ground|traffic|landmarks)\/.*?(_[a-z]+)?\.\w+$/, '$1$2')
      const g = (kinds[k] ??= { n: 0, mb: 0, from: 1e9, to: 0 })
      Object.assign(g, { n: g.n + 1, mb: g.mb + q.size / 1e6, from: Math.min(g.from, q.from - t0), to: Math.max(g.to, q.to - t0) })
    }
    for (const [k, g] of Object.entries(kinds)
      .sort((a, b) => b[1].mb - a[1].mb)
      .slice(0, 24))
      console.log(
        `   ${k.padEnd(34)} ${String(g.n).padStart(3)}개 ${g.mb.toFixed(2).padStart(6)}MB ${(g.from / 1000).toFixed(1)}~${(g.to / 1000).toFixed(1)}초`,
      )
  }
  console.log(JSON.stringify(r))
  log()
  await p.close()
}
writeFileSync(join(WORK, `zones_${name}.json`), JSON.stringify(out, null, 1))
await b.close()
free()
slow?.close()
