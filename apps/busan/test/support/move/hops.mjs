// 한 세션에서 여러 곳을 차례로 옮겨 다닌 뒤 글자 없는 간판(기록 층을 얻지 못한 메시)과 쌓인 옛 형상을 센다.
// 실행: node hops.mjs [--q "tier=0"] [--views a,b,...] [--last "near@daecheong_avenue" 화면을 남길 이름]
// 가까운(--near m, 기본 500) 간판에 글자 없는 것이 하나라도 남으면 1로 끝난다.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, collect, launch, ROOT, SHOTS, TAG, takeSlot, URL0 } from './lib.mjs'

const names = arg(
  '--views',
  'seomyeon_C5,seomyeon_C6,nampo_C5,nampo_C6,gwangalli_C7,bupyeong_market,jeonpo_cafe,yeonsan_avenue,haeundae_gunam,sajik_street,gaegeum_alley,daecheong_avenue',
).split(',')
const views = JSON.parse(readFileSync(join(ROOT, 'web/public/data/views.json')))
const near = Number(arg('--near', 500))
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const log = collect(p)
await p.goto(`${URL0}?view=${names[0]}&freeze&dpr=1&${arg('--q', 'tier=0')}`)
const ready = () =>
  p
    .waitForFunction(() => window.__busan?.ready && !window.__busan.info?.inflight, null, { timeout: 90000, polling: 250 })
    .then(
      () => true,
      () => false,
    )
await ready()
let bare = 0
for (const name of names) {
  const v = views.find((k) => k.id === name)
  await p.evaluate(({ pos, back, hfov }) => {
    const { camera: c, placeLight } = window.__busan
    c.position.set(...pos)
    c.lookAt(pos[0] - back[0] * 100, pos[1] - back[1] * 100, pos[2] - back[2] * 100)
    c.fov = (2 * Math.atan(Math.tan((hfov * Math.PI) / 360) / c.aspect) * 180) / Math.PI
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    placeLight?.()
  }, v)
  await p.waitForTimeout(2500)
  await ready()
  await p.waitForTimeout(1500)
  const n = await p.evaluate((near) => {
    const b = window.__busan
    const s = b.streamer
    const at = b.camera.position
    const gap = (q) => Math.hypot(Math.max(q.x - at.x, 0, at.x - q.x - 1000), Math.max(q.z - 1000 - at.z, 0, at.z - q.z))
    const out = { free: s.materials.signs.free, prior: 0, priorA: 0, held: 0, far: 0, bare: 0, bareAll: 0 }
    const held = new Set()
    for (const t of s.tiles) {
      if (t.prior) out.prior++
      if (t.prior?.name.endsWith('_a')) out.priorA++
      for (const g of [t.group, t.prior])
        for (const m of g?.children ?? []) {
          if (m.userData.record === undefined) continue
          if (m.userData.record >= 0) held.add(t)
          else {
            out.bareAll++
            if (g === t.group && gap(t) < near) out.bare++
          }
        }
    }
    out.held = held.size
    out.far = [...held].filter((t) => gap(t) > 3000).length
    out.buffers = Math.round((b.gpu?.memory?.() ?? b.renderer?.info?.memory)?.total / 1e6) || undefined
    return out
  }, near)
  bare = n.bare
  console.log(name.padEnd(18), JSON.stringify(n))
}
if (arg('--last', '')) await p.screenshot({ path: join(SHOTS, `${TAG}${arg('--last')}.png`) })
log()
await b.close()
free()
process.exit(bare ? 1 : 0)
