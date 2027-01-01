// 화면을 한 번만 띄우고 여러 자리를 돌며 찍는다. 자리마다 새로 띄우면 자료를 다시 받고, 화면 자리(slot.mjs) 넷을 여럿이 나눠 쓸 때 오래 기다린다.
// 실행: node test/support/tour-shots.mjs <꼬리> [--air 14,15] [--views w3_seomyeon,w6_sanbok] [--at "이름=동,높이,남,방위,숙임,화각;..."] [--time afternoon] [--q "..."]
//       [--vars '{"a":"__busan...","b":"..."}'] 자리마다 식을 하나씩 걸고 따로 찍는다(파일 꼬리는 <꼬리><이름>). 되돌리는 식은 넣지 않으므로 식마다 값을 모두 준다
// 결과: data/work/web/shots/far_<꼬리>_<화각>_a14_<시간>.png, far_<꼬리>_<화각>_<시간>.png
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const tag = process.argv[2]
const time = arg('--time', 'afternoon')
const views = JSON.parse(readFileSync(join(root, 'web/public/data/views.json')))
const pairs = JSON.parse(readFileSync(join(root, 'data/work/web/v2/pairs/air.json'))).pairs
const vars = JSON.parse(arg('--vars', '{"":""}'))
const find = (id) => views.find((v) => v.id === id)
const jobs = [
  ...arg('--air', '')
    .split(',')
    .filter(Boolean)
    .map((n) => pairs.find((p) => p.no === Number(n)))
    .map((p) => ({ name: `${p.view}_a${String(p.no).padStart(2, '0')}`, view: find(p.view), at: p.at })),
  ...arg('--views', '')
    .split(',')
    .filter(Boolean)
    .map((id) => ({ name: id, view: find(id) })),
  ...arg('--at', '')
    .split(';')
    .filter(Boolean)
    .map((s) => ({ name: s.split('=')[0], view: find('gw_b'), at: s.split('=')[1] })),
]
// 화각과 자리를 카메라에 옮긴다. 자리(at)의 뜻은 shot.mjs와 같다
const place = (j) => {
  const light = 'c.updateProjectionMatrix();c.updateMatrixWorld();b.placeLight?.();'
  const wide = (fov) => `c.fov=2*Math.atan(Math.tan(${fov}*Math.PI/360)/c.aspect)*180/Math.PI;`
  if (!j.at) {
    const [p, k] = [j.view.pos, j.view.back]
    return `{const b=__busan,c=b.camera;c.position.set(${p});c.lookAt(${p[0]}-(${k[0]})*100,${p[1]}-(${k[1]})*100,${p[2]}-(${k[2]})*100);${wide(j.view.hfov)}${light}}`
  }
  const [x, h, z, az, pitch, fov] = j.at.split(',').map(Number)
  return `{const b=__busan,c=b.camera;const g=b.controls.groundAt(${x},${z});c.position.set(${x},g+${h},${z});const a=${az}*Math.PI/180,p=${pitch}*Math.PI/180;c.lookAt(${x}+Math.sin(a)*Math.cos(p)*100,g+${h}-Math.sin(p)*100,${z}-Math.cos(a)*Math.cos(p)*100);${fov ? wide(fov) : ''}${light}}`
}
const W = Number(arg('--w', 1280))
const free = await takeSlot()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const p = await browser.newPage({ viewport: { width: W, height: Math.round(W * 0.5625) }, deviceScaleFactor: 1 })
const log = new Set()
p.on('console', (m) => m.type() === 'error' && log.add(m.text().slice(0, 500)))
p.on('pageerror', (e) => log.add('pageerror: ' + String(e).slice(0, 900)))
const t0 = Date.now()
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${jobs[0].view.id}&freeze&dpr=1&time=${time}&${arg('--q', '')}`)
const ready = () =>
  p
    .waitForFunction(() => window.__busan?.ready, null, { timeout: 60000, polling: 250 })
    .then(
      () => true,
      () => false,
    )
if (!(await ready())) console.log('시간 초과')
for (const j of jobs) {
  await p.setViewportSize({ width: W, height: Math.round(W * (j.view.aspect || 0.5625)) })
  await p.waitForTimeout(300)
  await p.evaluate(place(j))
  await p.waitForTimeout(2500)
  await ready()
  await p.waitForTimeout(700)
  for (const [k, js] of Object.entries(vars)) {
    if (js) {
      await p.evaluate(js)
      await p.waitForTimeout(1300)
    }
    await p.screenshot({ path: join(root, `data/work/web/shots/far_${tag}${k}_${j.name}_${time}.png`) })
  }
  const i = await p.evaluate(() => ({ ...window.__busan.info, webgpu: window.__busan.webgpu }))
  console.log(j.name, `${((Date.now() - t0) / 1000).toFixed(0)}초 삼각형 ${i.triangles} 그리기 ${i.draws} a${i.a} c${i.c} d${i.d}${i.webgpu ? '' : ' WebGL2'}`)
}
;[...log].slice(0, 8).forEach((l) => console.log('   ', l))
await browser.close()
free()
