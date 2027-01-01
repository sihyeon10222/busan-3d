// 정한 자리에서 화면을 찍는다. 개발 서버(npm run dev)가 떠 있어야 한다.
// 실행: node test/support/shot.mjs <이름> --at "x,지면 위 높이,z,방위각(0=북 90=동),숙임 각[,가로 화각]" [--w 1920] [--h 1080] [--dpr 1] [--q "time=night&quality=ultra"] [--eval "<JS>"]
//       또는 --eye "x,y,z" --look "x,y,z" (절대 좌표. 실내처럼 지면 위 높이로는 못 정하는 자리)
// 결과: work/shots/<이름>.png. 여러 장을 한꺼번에 띄우지 않게 slot.mjs로 차례를 기다린다.
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const out = join(root, 'work/shots')
mkdirSync(out, { recursive: true })
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const name = process.argv[2]
if (!name || name.startsWith('--')) throw new Error('이름을 첫 인자로 준다')
const W = Number(arg('--w', 1920))
const H = Number(arg('--h', 1080))
const at = arg('--at', '')
const eye = arg('--eye', '')
const place = () => {
  if (eye) return `const k=__kmou,c=k.camera;c.position.set(${eye});c.lookAt(${arg('--look', '0,0,0')});c.updateMatrixWorld();k.controls.sync();`
  const [x, h, z, az, pitch, fov] = at.split(',').map(Number)
  return `const k=__kmou,c=k.camera;const g=k.ground.at(${x},${z});c.position.set(${x},g+${h},${z});const a=${az}*Math.PI/180,p=${pitch}*Math.PI/180;c.lookAt(${x}+Math.sin(a)*Math.cos(p)*100,g+${h}-Math.sin(p)*100,${z}-Math.cos(a)*Math.cos(p)*100);${fov ? `c.fov=2*Math.atan(Math.tan(${fov}*Math.PI/360)/c.aspect)*180/Math.PI;c.updateProjectionMatrix();` : ''}c.updateMatrixWorld();k.controls.sync();`
}
const free = await takeSlot()
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: Number(arg('--dpr', 1)) })
const log = new Set()
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.add(`${m.type()}: ${m.text().slice(0, 600)}`))
p.on('pageerror', (e) => log.add('pageerror: ' + String(e).slice(0, 900)))
const t0 = Date.now()
await p.goto(`http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/?freeze&${arg('--q', '')}`)
const ready = () =>
  p
    .waitForFunction(() => window.__kmou?.ready, null, { timeout: Number(arg('--wait', 60000)), polling: 250 })
    .then(
      () => true,
      () => false,
    )
let ok = await ready()
if (at || eye) {
  await p.evaluate(place())
  // 옮겨 간 자리에서 보일 것을 받고 시간 누적이 가라앉을 때까지 기다린다
  await p.waitForTimeout(1500)
  ok = (await ready()) && ok
  // 실내는 층을 받고 나서야 빛이 자리를 잡는다
  if (eye) await p.waitForTimeout(2500)
}
if (arg('--eval', '')) {
  await p.evaluate(arg('--eval', ''))
  await p.waitForTimeout(1200)
}
const info = await p.evaluate(() => ({
  ...(window.__kmou?.info ?? {}),
  webgpu: window.__kmou?.webgpu,
  preset: window.__kmou?.preset,
  frames: window.__kmou?.frames,
}))
const f = join(out, `${name}.png`)
await p.screenshot({ path: f })
console.log(f, ok ? '준비됨' : '시간 초과', ((Date.now() - t0) / 1000).toFixed(1) + '초', JSON.stringify(info))
;[...log].slice(0, 12).forEach((l) => console.log('   ', l))
await b.close()
free()
process.exit(ok ? 0 : 1)
