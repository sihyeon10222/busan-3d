// 화면 크기마다 첫 화면에서 걷기, 장소에 닿은 뒤의 설명, 투어 자막, 장소 창을 찍고 글자 상자가 겹치는지 잰다.
// 실행: node phone.mjs <이름> --size 844x390 [--dpr 2] [--q "tier=3"] [--mobile] [--places haeundae_sky,marine_yacht]
import { join } from 'node:path'
import { arg, collect, flag, launch, opened, SHOTS, TAG, takeSlot, URL0 } from './lib.mjs'

const name = process.argv[2]
const [width, height] = arg('--size', '390x844').split('x').map(Number)
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({
  viewport: { width, height },
  deviceScaleFactor: Number(arg('--dpr', 2)),
  ...(flag('--mobile') ? { isMobile: true, hasTouch: true } : {}),
})
const log = collect(p)
const shot = (n) => p.screenshot({ path: join(SHOTS, `${TAG}ph_${name}_${n}.png`) })
const press = (t) => p.evaluate((t) => [...document.querySelectorAll('.ui button')].find((x) => x.textContent.trim() === t)?.click(), t)
/** 보이는 글자 상자 가운데 서로 겹치는 짝과 화면 밖으로 나간 것 */
const clash = () =>
  p.evaluate(() => {
    const pick = { 설명: '.title p', 출처: '.credit', 조이스틱: '.stick', 오르내림: '.lift', 단추줄: '.plate__row', 투어: '.tourbar' }
    const box = Object.entries(pick).flatMap(([k, q]) =>
      [...document.querySelectorAll(q)]
        .filter((e) => e.offsetParent && getComputedStyle(e).visibility !== 'hidden' && !(k === '설명' && getComputedStyle(e.closest('.title')).opacity < 0.1))
        .map((e) => {
          const r = document.createRange()
          r.selectNodeContents(e)
          const c = k === '설명' ? r.getBoundingClientRect() : e.getBoundingClientRect()
          return { k, l: c.left, t: c.top, r: c.right, b: c.bottom }
        }),
    )
    const out = []
    box.forEach((a, i) => {
      if (a.r > a.l && (a.l < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1)) out.push(`${a.k} 화면 밖`)
      for (const c of box.slice(i + 1)) if (a.k !== c.k && a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1) out.push(`${a.k}+${c.k}`)
    })
    return out
  })
/** 아래 단추 판이 놓인 자리. 화면 위쪽에 나오면 감추는 움직임이 잘못된 것이다 */
const plate = () =>
  p.evaluate(() => {
    const r = document.querySelector('.plate').getBoundingClientRect()
    return [r.top, r.bottom, scrollY, visualViewport.offsetTop, innerHeight].map(Math.round)
  })
/** 단추 판이 사라지거나 나타나는 0.5초 안에 재면 움직이는 중의 자리가 잡힌다. 멎을 때까지 기다린다 */
const settled = () =>
  p.waitForFunction(() => {
    const o = Number(getComputedStyle(document.querySelector('.chrome')).opacity)
    return o === 0 || o === 1
  })
const say = async (n) => {
  await settled()
  const hidden = await p.evaluate(() => getComputedStyle(document.querySelector('.chrome')).visibility)
  console.log(name, n, '겹침', JSON.stringify(await clash()), '판', JSON.stringify(await plate()), hidden)
}
await p.goto(`${URL0}?${arg('--q', '')}`)
await opened(p)
await p.waitForTimeout(8000)
await press('걷기')
await p.waitForFunction(() => window.__busan.controls.walking, null, { timeout: 25000 }).catch(() => console.log('걷기가 켜지지 않음'))
await p.waitForTimeout(1500)
await shot('walk')
await say('걷기')
for (const v of arg('--places', 'haeundae_sky,centum_sky').split(',')) {
  await press('장소')
  await p.waitForTimeout(600)
  if (v === 'haeundae_sky') await shot('places')
  await p.evaluate((i) => document.querySelector(`[data-place="${i}"]`)?.click(), v)
  await p.waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 30000 }).catch(() => 0)
  await p.waitForTimeout(1200)
  await shot(v)
  await say(v)
}
await press('자동 비행')
await p.waitForFunction(() => window.__busan.director.mode === 'tour', null, { timeout: 30000 }).catch(() => 0)
await p.waitForTimeout(1500)
await shot('tour')
await say('투어')
// 화면 가운데는 캔버스가 받아야 한다. 진짜 포인터로 끌고, 조이스틱을 밀어 본다
await press('멈추기')
await p.waitForTimeout(900)
const yaw = () => p.evaluate(() => window.__busan.controls.yaw)
const before = await yaw()
await p.mouse.move(width * 0.6, height * 0.35)
await p.mouse.down()
await p.mouse.move(width * 0.4, height * 0.35, { steps: 8 })
await p.mouse.up()
await p.waitForTimeout(500)
const turned = Math.round(((await yaw()) - before) * 57.3)
const stick = await p.evaluate(() => {
  const r = document.querySelector('.stick')?.getBoundingClientRect()
  return r?.width ? [r.left + r.width / 2, r.top + r.height / 2, r.width] : null
})
let moved = null
if (stick) {
  const at = () => p.evaluate(() => window.__busan.camera.position.toArray())
  const a = await at()
  await p.mouse.move(stick[0], stick[1])
  await p.mouse.down()
  await p.mouse.move(stick[0], stick[1] - stick[2] * 0.35, { steps: 4 })
  await p.waitForTimeout(1200)
  await p.mouse.up()
  const c = await at()
  moved = Math.round(Math.hypot(...c.map((v, i) => v - a[i])))
}
const middle = await p.evaluate(
  () => `${document.elementFromPoint(innerWidth / 2, innerHeight * 0.4)?.tagName} (판 ${getComputedStyle(document.querySelector('.chrome')).visibility})`,
)
console.log(name, '가운데', middle, '끌기로 돈 각', turned, '조이스틱으로 간 거리', moved)
console.log(
  '메모리',
  await p.evaluate(() => Math.round((window.__busan.renderer.info.memory.total ?? 0) / 1e5) / 10),
  'MB, 단계',
  await p.evaluate(() => window.__busan.tier.tier),
)
log()
await b.close()
free()
