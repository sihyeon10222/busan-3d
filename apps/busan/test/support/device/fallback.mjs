// WebGPU가 있다고 해 놓고 장치를 내주지 않는 기기에서 WebGL2로 다시 열리는지, 낮에 열어 밤으로 바꾸면 불빛이 켜지는지 본다.
// 실행: node fallback.mjs [--q "..."]   결과: shots/device2_fallback.png, device2_dusk_{0,1}.png
import { join } from 'node:path'
import { arg, collect, launch, SHOTS, takeSlot, tally, URL0, waitOpened } from './lib.mjs'

const q = arg('--q', '')
const free = await takeSlot()
const b = await launch()
const open = async (init) => {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const log = collect(p)
  if (init) await p.addInitScript(init)
  await p.goto(`${URL0}?${q}`)
  const ok = await waitOpened(p, 60000)
  return { p, log, ok }
}
const shot = (p, name) => p.screenshot({ path: join(SHOTS, `device2_${name}.png`) })
{
  const { p, log, ok } = await open(() => (GPUAdapter.prototype.requestDevice = () => Promise.reject(new Error('시험: 장치를 내주지 않음'))))
  console.log(
    '장치 거절',
    ok,
    JSON.stringify(
      await p.evaluate(() => ({
        webgpu: window.__busan?.webgpu,
        tier: window.__busan?.tier?.tier,
        text: document.querySelector('[class*=fatal]')?.textContent,
      })),
    ),
  )
  await shot(p, 'fallback')
  tally(log)
    .slice(0, 4)
    .forEach((l) => console.log('   !', l.slice(0, 200)))
  await p.close()
}
{
  const { p, log, ok } = await open()
  await p.waitForTimeout(7000)
  await p.evaluate(() => window.__busan.setTime('night'))
  for (const [i, ms] of [2000, 6000].entries()) {
    await p.waitForTimeout(ms)
    await shot(p, `dusk_${i}`)
  }
  console.log('낮에서 밤으로', ok)
  tally(log)
    .slice(0, 4)
    .forEach((l) => console.log('   !', l.slice(0, 200)))
}
await b.close()
free()
