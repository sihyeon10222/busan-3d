// 하늘 화각마다 걷기(F)를 눌러 내려선 화면을 찍고, 그 자리의 종류와 앞이 트인 거리를 적는다.
// 실행: node landing.mjs <이름> [--q "tier=0"] [--views a,b] [--size 960x540] [--dpr 1] [--mobile]
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, collect, flag, launch, opened, SHOTS, TAG, takeSlot, URL0, WORK } from './lib.mjs'

const name = process.argv[2]
const ALL =
  'gw_b,haeundae_sky,haeundae_dongbaek_sky,marine_sky,centum_sky,suyeong_sky,millak_sky,namcheon_sky,daeyeon_sky,igidae_sky,munhyeon_sky,jeonpo_sky,simin_sky,yeonsan_sky,sajik_sky,beomil_sky,gamman_sky,uam_sky,choryang_sky,bosu_sky,yeongdo_bongnae_sky,dongsam_sky,songdo_sky,gamcheon_sky,daesin_sky,gaya_sky,sasang_sky,goejeong_sky,w3_seomyeon,w4_nampo'
const views = arg('--views', ALL).split(',')
const [width, height] = arg('--size', '960x540').split('x').map(Number)
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({
  viewport: { width, height },
  deviceScaleFactor: Number(arg('--dpr', 1)),
  ...(flag('--mobile') ? { isMobile: true, hasTouch: true } : {}),
})
const log = collect(p)
await p.goto(`${URL0}?view=${views[0]}&${arg('--q', '')}`)
await opened(p)
await p.waitForTimeout(9000)
const out = []
for (const v of views) {
  await p.evaluate(async (id) => {
    const b = window.__busan
    const { viewPose } = await import('/src/app/view.ts')
    const v = (await fetch('/data/views.json').then((r) => r.json())).find((x) => x.id === id)
    if (b.controls.walking) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f' }))
    b.controls.walking = false
    b.director.jump(viewPose(v))
  }, v)
  await p.waitForTimeout(3500)
  await p.keyboard.press('KeyF')
  const ok = await p
    .waitForFunction(() => window.__busan.controls.walking, null, { timeout: 20000 })
    .then(
      () => true,
      () => false,
    )
  await p.waitForTimeout(2500)
  const at = await p.evaluate(() => {
    const b = window.__busan
    const c = b.camera.position
    return {
      x: Math.round(c.x * 10) / 10,
      z: Math.round(c.z * 10) / 10,
      up: Math.round((c.y - b.controls.floor(c.x, c.z)) * 100) / 100,
      yaw: Math.round((-b.controls.yaw * 180) / Math.PI + 360) % 360,
    }
  })
  await p.screenshot({ path: join(SHOTS, `${TAG}land_${name}_${v}.png`) })
  out.push({ v, ok, ...at })
  console.log(JSON.stringify(out.at(-1)))
}
writeFileSync(join(WORK, `land_${name}.json`), JSON.stringify(out))
log()
await b.close()
free()
