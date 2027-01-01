// WebGL2에서 확장 하나를 숨긴 채 띄워 무엇이 깨지는지 본다. 실행: node noext.mjs EXT_clip_control gw_b,seomyeon_S4
import { join } from 'node:path'
import { collect, launch, SHOTS, takeSlot, tally, URL0, waitReady } from './lib.mjs'

const hide = process.argv[2].split(',')
const views = process.argv[3].split(',')
const b = await launch()
for (const v of views) {
  const free = await takeSlot()
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const log = collect(p)
  await p.addInitScript(`(() => {
    const hide = ${JSON.stringify(hide)}
    const P = WebGL2RenderingContext.prototype
    const ge = P.getExtension, gs = P.getSupportedExtensions
    P.getExtension = function (n) { return hide.includes(n) ? null : ge.call(this, n) }
    P.getSupportedExtensions = function () { return gs.call(this).filter((n) => !hide.includes(n)) }
  })()`)
  await p.goto(`${URL0}?view=${v}&freeze&dpr=1&webgl`)
  const ok = await waitReady(p, 90000)
  await p.waitForTimeout(1500)
  const info = await p.evaluate(() => ({
    tri: window.__busan?.info?.triangles,
    webgpu: window.__busan?.webgpu,
    reversed: window.__busan?.renderer?.reversedDepthBuffer,
  }))
  await p.screenshot({ path: join(SHOTS, `device_no_${hide[0]}_${v}.png`) })
  console.log(v, ok ? '준비됨' : '시간 초과', JSON.stringify(info))
  tally(log)
    .slice(0, 8)
    .forEach((l) => console.log('   !', l.slice(0, 400)))
  await p.close()
  free()
}
await b.close()
