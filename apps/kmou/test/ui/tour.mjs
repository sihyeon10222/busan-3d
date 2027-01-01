// 자동 둘러보기를 처음부터 끝까지 돌려, 카메라가 땅이나 건물 속으로 들어가는 구간이 없는지 본다. 개발 서버(npm run dev)가 떠 있어야 한다.
// 실행: node test/ui/tour.mjs [--q "quality=low"]
// 길을 세 구간으로 나눠 동시에 돈다(40초쯤). 0.2초마다 카메라의 자리를 적어 땅 위 높이와, 해양대 건물의 외곽선 안에서 지붕보다 낮은지를 잰다.
// 건물의 외곽선과 높이는 public/data/campus/interior.json에서 읽는다(실내를 지은 건물만. 바깥 기관의 건물은 땅 위 높이로만 걸러진다).
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from '../support/slot.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
/** 땅에서 이만큼은 떠 있어야 한다(m) */
const CLEAR = 6
/** 길을 이만큼 나눠 동시에 돈다(화면 잠금이 넷까지 허락한다) */
const PARTS = 3
const buildings = JSON.parse(readFileSync(join(root, 'public/data/campus/interior.json'), 'utf8')).buildings
const inside = (ring, x, z) => {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]
    const [xj, zj] = ring[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}

const errors = []
/** 길의 한 구간 [from, to](0~1)을 돌며 적은 표본 */
const fly = async (from, to) => {
  const free = await takeSlot()
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] })
  try {
    const p = await b.newPage({ viewport: { width: 960, height: 600 } })
    p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
    await p.goto(`http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/?${arg('--q', 'quality=low')}`)
    await p.waitForFunction(() => window.__kmou?.ready, null, { timeout: 90000 })
    await p.click('button[title]:has-text("▶")')
    await p.evaluate((u) => window.__kmou.tour.seek(u), from)
    const out = []
    const t0 = Date.now()
    while (Date.now() - t0 < 240000) {
      await p.waitForTimeout(200)
      const s = await p.evaluate(() => {
        const k = window.__kmou
        const c = k.camera.position
        return {
          x: c.x,
          y: c.y,
          z: c.z,
          u: k.tour.progress,
          active: k.tour.active,
          ground: k.ground.at(c.x, c.z),
          place: document.querySelector('.place')?.textContent ?? '',
        }
      })
      out.push(s)
      if (!s.active || s.u >= to) return out
    }
    errors.push(`구간 ${from.toFixed(2)}~${to.toFixed(2)}이 끝나지 않는다`)
    return out
  } finally {
    await b.close()
    free()
  }
}
const t0 = Date.now()
const parts = await Promise.all(Array.from({ length: PARTS }, (_, i) => fly(i / PARTS, (i + 1) / PARTS)))
const samples = parts.flat()

const low = samples.filter((s) => s.y - s.ground < CLEAR)
const hit = []
for (const s of samples)
  for (const g of buildings) {
    if (s.y > g.max[1] + 1 || !inside(g.ring, s.x, s.z)) continue
    hit.push(`${g.name}(${s.x.toFixed(0)}, ${s.y.toFixed(0)}, ${s.z.toFixed(0)}, 지붕 ${g.max[1].toFixed(0)})`)
  }
const names = [...new Set(samples.map((s) => s.place).filter(Boolean))]
const length = parts.reduce((sum, q) => sum + q.slice(1).reduce((n, s, i) => n + Math.hypot(s.x - q[i].x, s.y - q[i].y, s.z - q[i].z), 0), 0)
let failed = 0
const check = (ok, what) => {
  console.log(ok ? '  통과' : '  실패', what)
  if (!ok) failed++
}
console.log(`둘러보기 ${((Date.now() - t0) / 1000).toFixed(0)}초, ${(length / 1000).toFixed(2)}km, 표본 ${samples.length}`)
check(names.length >= 8, `들른 곳의 이름이 뜬다: ${names.join(' / ')}`)
check(
  low.length === 0,
  `땅에서 ${CLEAR}m 넘게 떠 있다${low.length ? `: ${low.length}곳이 낮다(가장 낮은 곳 ${Math.min(...low.map((s) => s.y - s.ground)).toFixed(1)}m)` : ''}`,
)
check(hit.length === 0, `건물 속을 지나지 않는다${hit.length ? ': ' + [...new Set(hit)].slice(0, 4).join(', ') : ''}`)
check(samples.at(-1).u >= 1, '길의 끝까지 간다')
check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
console.log(failed ? `실패 ${failed}개` : '모두 통과')
process.exit(failed ? 1 : 0)
