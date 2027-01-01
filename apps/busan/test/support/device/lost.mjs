// 그래픽 장치를 일부러 잃게 한 뒤 "다시 열기"가 한 단계 아래 기기 단계로 여는지 본다.
// 실행: node lost.mjs ["<주소 뒤 질의>"]   (tier=를 주면 시험으로 보고 하한을 적지 않는 것도 확인할 수 있다)
import { collect, launch, takeSlot, URL0, waitOpened } from './lib.mjs'

const q = process.argv[2] ?? ''
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
collect(p)
await p.goto(`${URL0}?view=gw_b${q ? '&' + q : ''}`)
await waitOpened(p)
const state = () =>
  p.evaluate(() => ({
    tier: window.__busan.tier.tier,
    cap: JSON.parse(localStorage.getItem('busan3d:tier-cap') ?? 'null'),
    height: Math.round(window.__busan.camera.position.y),
  }))
console.log('처음', JSON.stringify(await state()))
await p.evaluate(() => {
  const d = window.__busan.renderer.backend.device
  if (d) d.destroy()
  else window.__busan.renderer.domElement.dispatchEvent(new Event('webglcontextlost'))
})
await p.waitForSelector('.fatal button, [class*=fatal] button', { timeout: 10000 })
console.log('잃은 뒤', JSON.stringify(await state()), await p.evaluate(() => document.querySelector('[class*=fatal]')?.textContent?.slice(0, 80)))
await Promise.all([p.waitForNavigation({ timeout: 30000 }), p.click('[class*=fatal] button')])
const ok = await waitOpened(p)
console.log('다시 연 뒤', ok, JSON.stringify(await state()))
await b.close()
free()
