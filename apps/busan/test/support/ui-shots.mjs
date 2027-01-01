// 화면의 글자와 단추를 실제로 눌러 본다: 투어 줄의 이름이 겹치는지, 지도의 점이 제 권역으로 가는지, 설명 줄과 안내가 읽히는지.
// 실행: node ui-shots.mjs <이름> [--size 1280x720] [--touch] [--q "tier=3"] [--places a,b] [--parts 0,9,23]
import { join } from 'node:path'
import { arg, collect, flag, launch, opened, SHOTS, TAG, takeSlot, URL0 } from './move/lib.mjs'

const name = process.argv[2]
const [width, height] = arg('--size', '1280x720').split('x').map(Number)
const free = await takeSlot()
const b = await launch()
const page = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: flag('--touch'), hasTouch: flag('--touch') })
const p = await page.newPage()
const log = collect(p)
const shot = async (n) => p.screenshot({ path: join(SHOTS, `${TAG}ui_${name}_${n}.png`) })
const press = (sel) => p.evaluate((s) => document.querySelector(s).click(), sel)
await p.goto(`${URL0}?${arg('--q', 'tier=3')}`)
await opened(p)
await p.waitForTimeout(3000)
/** 손이나 마우스로 그 자리를 누른다 */
const tap = (x, y) => (flag('--touch') ? p.touchscreen.tap(x, y) : p.mouse.click(x, y))

await p.evaluate(() => {
  const h = window.__busan.ui.handlers
  const go = h.go.bind(h)
  h.go = (id) => (window.__went = id) && go(id)
})
await press('[aria-controls="panel-places"]')
await p.waitForTimeout(1500)
await shot('places')
const covered = await p.evaluate(() => {
  const c = document.querySelector('.panel--places .panel__close').getBoundingClientRect()
  return document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)?.className
})
console.log('닫기 단추 자리에 있는 것:', covered)
for (const region of ['서면', '남포동', '센텀시티', '전포', '해운대']) {
  const at = await p.evaluate((r) => {
    const n = [...document.querySelectorAll('.chart__spot')].find((e) => e.getAttribute('aria-label').startsWith(r))
    if (!n || !n.offsetParent) return null
    // 앞서 고른 권역의 목록으로 내려가 지도가 밀려 올라갔을 수 있다
    n.scrollIntoView({ block: 'center' })
    const q = n.getBoundingClientRect()
    return [q.left + q.width / 2, q.top + q.height / 2]
  }, region)
  if (!at) {
    console.log(region, '점 없음')
    continue
  }
  await tap(...at)
  await p.waitForTimeout(400)
  console.log(
    region,
    '->',
    await p.evaluate(() => window.__went),
    '/ 그 권역의 첫 장소:',
    await p.evaluate((r) => window.__busan.ui.all.find((v) => v.group === r)?.id, region),
  )
  if (!(await p.evaluate(() => window.__busan.ui.panels.current))) await press('[aria-controls="panel-places"]')
  await p.waitForTimeout(600)
}
for (const id of arg('--places', 'namhang_bridge_park,yeonsan_avenue').split(',').filter(Boolean)) {
  await p.evaluate((i) => window.__busan.ui.pick(i), id)
  await p.waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 60000 })
  await p.waitForTimeout(1800)
  await shot(id)
}
await p.evaluate(() => window.__busan.ui.handlers.tour.toggle())
await p.waitForTimeout(1500)
console.log('투어를 시작한 뒤 열린 창:', await p.evaluate(() => window.__busan.ui.panels.current))
for (const i of arg('--parts', '3,12,23').split(',').map(Number)) {
  await p.evaluate((i) => window.__busan.ui.handlers.tour.skip(i), i)
  await p.waitForTimeout(6000)
  await p.mouse.move(width / 2, height / 2 + (i % 2))
  await p.waitForTimeout(700)
  await shot(`tour${i}`)
  // 보이는 이름끼리, 이름과 단추가 겹치는지
  console.log(
    i,
    await p.evaluate(() => {
      const shown = [...document.querySelectorAll('.tourbar__name, .tourbar__stop, .tourbar__main')].filter((e) => getComputedStyle(e).visibility === 'visible')
      const r = shown.map((e) => ({ t: e.textContent, q: e.getBoundingClientRect() }))
      const hit = []
      for (const a of r) for (const b of r) if (a !== b && a.q.left < b.q.left && a.q.right > b.q.left + 1) hit.push(`${a.t}/${b.t}`)
      return `보이는 것 ${r.map((x) => x.t).join(' ')} · 겹침 ${hit.join(', ') || '없음'}`
    }),
  )
}
log()
await b.close()
free()
