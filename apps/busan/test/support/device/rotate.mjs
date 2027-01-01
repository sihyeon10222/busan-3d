// 휴대폰을 돌렸을 때: 세로로 열고 가로, 다시 세로로 바꾸며 그리는 크기와 화각, 배치를 본다. 눈높이에서도 한 번 돌린다.
// 실행: node rotate.mjs [--q "..."]   결과: shots/<BUSAN_TAG>_rotate_{0,1,2,3}.png
import { join } from 'node:path'
import { arg, collect, launch, SHOTS, takeSlot, tally, URL0, waitOpened } from './lib.mjs'

const free = await takeSlot()
const b = await launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
const p = await ctx.newPage()
const log = collect(p)
const q = arg('--q', '')
await p.goto(`${URL0}${q ? '?' + q : ''}`)
await waitOpened(p)
await p.waitForTimeout(6000)
let n = 0
const look = async (width, height) => {
  await p.setViewportSize({ width, height })
  await p.waitForTimeout(1500)
  await p.screenshot({ path: join(SHOTS, `${process.env.BUSAN_TAG ?? 'device2'}_rotate_${n++}.png`) })
  console.log(
    JSON.stringify(
      await p.evaluate(() => {
        const { camera, renderer, governor, pacer, tier } = window.__busan
        const c = renderer.domElement
        const out = [...document.querySelectorAll('button')].filter((e) => {
          const r = e.getBoundingClientRect()
          return (
            r.width &&
            getComputedStyle(e).visibility !== 'hidden' &&
            (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1) &&
            !e.closest('[hidden]')
          )
        }).length
        return {
          창: [innerWidth, innerHeight],
          캔버스: [c.width, c.height, c.clientWidth, c.clientHeight],
          비율: Math.round(camera.aspect * 100) / 100,
          세로화각: Math.round(camera.fov),
          칸: governor.level,
          간격: pacer?.every,
          단계: tier.tier,
          밖으로나간단추: out,
        }
      }),
    ),
  )
}
await look(390, 844)
await look(844, 390)
await look(390, 844)
await p.evaluate(() => window.__busan.go('nampo_C5'))
await p.waitForTimeout(9000)
await look(844, 390)
tally(log)
  .slice(0, 6)
  .forEach((l) => console.log('   !', l))
await b.close()
free()
