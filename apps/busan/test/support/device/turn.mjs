// 고개를 돌렸을 때 새로 보이는 타일이 제 단계가 되기까지 얼마나 걸리고 그동안 어떻게 보이는지 본다.
// 시야 밖 타일을 먼 단계로만 쥐는 설정(device.leanTiles)이 화면에 주는 값이다. 로컬 디스크라 받는 시간은 실제 망보다 짧다.
// 돌린 뒤에 받은 자료의 바이트를 함께 적는다. 회선 속도로 나누면 실제 망에서 걸릴 시간을 어림할 수 있다.
// 실행: node turn.mjs <꼬리> "<주소 뒤 질의>" [--view gw_b] [--deg 150] [--size 1280x720] [--dpr 1] [--hold]
//   --hold: 돌린 직후의 화면(_1)을 타일을 하나도 받지 못한 상태로 찍는다. 느린 망에서 보게 될 가장 나쁜 화면이다
import { join } from 'node:path'
import { arg, collect, fileSize, launch, SHOTS, takeSlot, tally, URL0, waitOpened, WEB } from './lib.mjs'

const tag = process.argv[2]
const q = process.argv[3] ?? ''
const view = arg('--view', 'gw_b')
const deg = Number(arg('--deg', 150))
const [width, height] = arg('--size', '1280x720').split('x').map(Number)
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 1)) })
const log = collect(p)
let got = []
p.on('requestfinished', (r) => {
  const path = decodeURIComponent(new URL(r.url()).pathname)
  if (path.startsWith('/data/')) got.push(fileSize(join(WEB, 'public', path)))
})
await p.goto(`${URL0}?view=${view}${q ? '&' + q : ''}`)
const ok = await waitOpened(p)
await p.waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 20000, polling: 200 }).catch(() => {})
await p.waitForTimeout(3000)
/** 화면에 드는 타일 가운데 거리로 정한 단계보다 거칠게 떠 있는 것의 수 */
const pending = () =>
  p.evaluate(() => {
    const s = window.__busan.streamer
    const rank = { a: 0, c: 1, d: 2 }
    let coarse = 0
    let seen = 0
    for (const t of s.tiles) {
      if (!t.lods || !s.sight?.has(t.id)) continue
      seen++
      if (t.shown === undefined || rank[t.shown] > rank[t.wanted]) coarse++
    }
    return { seen, coarse, ...s.stats() }
  })
console.log(JSON.stringify({ tag, q, ok, before: await pending() }))
await p.screenshot({ path: join(SHOTS, `device2_turn_${tag}_0.png`) })
const hold = process.argv.includes('--hold')
if (hold) await p.evaluate(() => (window.__busan.streamer.maxInflight = 0))
const t0 = Date.now()
got = []
await p.evaluate(
  (rad) => {
    const b = window.__busan
    const pose = b.director.pose()
    b.director.jump({ ...pose, yaw: pose.yaw + rad })
  },
  (deg * Math.PI) / 180,
)
// 시야 판정은 6프레임에 한 번이라 조금 기다려야 새로 보이는 타일이 잡힌다
await p.waitForTimeout(hold ? 1200 : 350)
await p.screenshot({ path: join(SHOTS, `device2_turn_${tag}_1.png`) })
if (hold) await p.evaluate(() => (window.__busan.streamer.maxInflight = 8))
const rows = []
let settled = null
for (let i = 0; i < 120; i++) {
  const s = await pending()
  rows.push({ ms: Date.now() - t0, ...s })
  if (!s.coarse && !s.inflight) {
    settled = Date.now() - t0
    break
  }
  await p.waitForTimeout(250)
}
await p.waitForTimeout(1500)
await p.screenshot({ path: join(SHOTS, `device2_turn_${tag}_2.png`) })
console.log(
  JSON.stringify({
    tag,
    deg,
    settledMs: settled,
    files: got.length,
    MB: Number((got.reduce((a, n) => a + n, 0) / 1e6).toFixed(2)),
    first: rows[0],
    rows: rows.filter((_, i) => i % 4 === 0).slice(0, 12),
  }),
)
tally(log)
  .slice(0, 8)
  .forEach((l) => console.log('   !', l))
await b.close()
free()
