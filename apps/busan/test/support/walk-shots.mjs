// 여러 자리를 한 화면에서 차례로 옮겨 가며 찍는다. shot.mjs --at을 여러 번 부르면 자리마다 처음부터 여느라 화면 자리를 오래 쥔다.
// 실행: node test/support/walk-shots.mjs <이름> <화각> "<꼬리>=<동,지면 위 높이,남(three z),방위각,숙임[,가로 화각]>" ... [--q "time=noon&overlay=..."] [--w 1280]
// --say "<JS 식>"의 값을 자리마다 함께 적는다. 결과: ../data/work/web/shots/<이름>_<꼬리>.png. 자리의 뜻은 shot.mjs의 --at과 같다
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../data/work/web/shots')
mkdirSync(out, { recursive: true })
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const [name, view, ...rest] = process.argv.slice(2)
const spots = rest.filter((a) => /^\w+=[-\d.]+,/.test(a)).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])
const W = Number(arg('--w', 1280))
const go = (at) => {
  const [x, h, z, az, pitch, fov] = at.split(',').map(Number)
  return `(async()=>{const b=__busan,c=b.camera;await b.walkFloor?.ready(${x},${z});const g=b.controls.groundAt(${x},${z});c.position.set(${x},g+${h},${z});const a=${az}*Math.PI/180,p=${pitch}*Math.PI/180;c.lookAt(${x}+Math.sin(a)*Math.cos(p)*100,g+${h}-Math.sin(p)*100,${z}-Math.cos(a)*Math.cos(p)*100);c.fov=2*Math.atan(Math.tan(${fov || 70}*Math.PI/360)/c.aspect)*180/Math.PI;c.updateProjectionMatrix();c.updateMatrixWorld();b.placeLight?.()})()`
}
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const free = await takeSlot(false)
const p = await b.newPage({ viewport: { width: W, height: Math.round(W * 0.5625) }, deviceScaleFactor: 1 })
const log = new Set()
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.add(`${m.type()}: ${m.text().slice(0, 300)}`))
p.on('pageerror', (e) => log.add('pageerror: ' + String(e).slice(0, 600)))
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${view}&freeze&dpr=1&${arg('--q', '')}`)
await p.waitForFunction(() => window.__busan?.ready, null, { timeout: 60000, polling: 250 }).catch(() => log.add('시간 초과'))
for (const [tag, at] of spots) {
  const t0 = Date.now()
  await p.evaluate(go(at))
  await p.waitForTimeout(2500)
  await p.waitForFunction(() => !window.__busan.info?.inflight, null, { timeout: 30000, polling: 250 }).catch(() => {})
  await p.waitForTimeout(1500)
  const i = await p.evaluate(() => window.__busan.info)
  await p.screenshot({ path: join(out, `${name}_${tag}.png`) })
  const said = arg('--say', '') ? await p.evaluate(arg('--say', '')) : ''
  console.log(tag, ((Date.now() - t0) / 1000).toFixed(1) + '초', '삼각형', i.triangles, '그리기', i.draws, said)
}
;[...log].slice(0, 12).forEach((l) => console.log('   ', l))
free()
await b.close()
