// 첫 화면이 열리는 과정을 찍는다: 열린 직후, 2초, 6초, 12초 뒤. 먼 단계로 먼저 연 타일과 미룬 기능이 채워지는 모습을 본다.
// 실행: node opening.mjs <이름> [--q "tier=3&overlay=_v2/device"] [--size 1280x720] [--dpr 1] [--mobile]
import { join } from 'node:path'
import { arg, collect, launch, SHOTS, takeSlot, tally, URL0 } from './lib.mjs'

const name = process.argv[2]
const q = arg('--q', '')
const [width, height] = arg('--size', '1280x720').split('x').map(Number)
const mobile = process.argv.includes('--mobile')
const free = await takeSlot()
const b = await launch()
const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 1)), isMobile: mobile, hasTouch: mobile })
const p = await ctx.newPage()
const log = collect(p)
const t0 = Date.now()
await p.goto(`${URL0}${q ? '?' + q : ''}`)
await p.waitForFunction(() => window.__busan?.opened, null, { timeout: 90000, polling: 50 })
const opened = Date.now() - t0
const state = () =>
  p.evaluate(() => {
    const b = window.__busan
    return {
      ...b.streamer.stats(),
      tri: b.info.triangles,
      draws: b.info.draws,
      features: b.features.map((f) => f.name),
      level: b.governor.level,
      tier: b.tier.tier,
      bench: b.tier.probe.benchMs,
    }
  })
for (const [tag, wait] of [
  ['0', 300],
  ['2', 1700],
  ['6', 4000],
  ['12', 6000],
]) {
  await p.waitForTimeout(wait)
  await p.screenshot({ path: join(SHOTS, `device_open_${name}_${tag}.png`) })
  console.log(`${tag}초`, JSON.stringify(await state()))
}
console.log('열림', opened, 'ms')
tally(log)
  .slice(0, 8)
  .forEach((l) => console.log('   !', l))
await b.close()
free()
