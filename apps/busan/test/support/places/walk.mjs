// 화면 하나를 띄워 둔 채 장소를 옮겨 다니며 찍는다. 장소마다 새로 여는 shot.mjs보다 몇 배 빠르고, 자리(slot.mjs)도 하나만 쓴다.
// 실행: BUSAN_PORT=5185 node test/support/places/walk.mjs <all|id,id,...> [--out spots] [--tag aft] [--time afternoon|night,dusk] [--q "overlay=_v2/spots"] [--each 12]
//   --ats <파일.json>: [{"id": "이름", "at": "동,지면 위 높이,남(three z),방위,숙임[,가로 화각]"}] 목록의 임의 자리를 찍는다(shot.mjs --at과 같은 식)
//   --each 장마다 화면을 닫고 자리를 놓아 다른 작업이 끼어들게 한다. 시간을 여럿 주면 한 장소에서 이어 찍고 꼬리에 시간을 붙인다
// 결과: data/work/web/shots/<out>_<id>_<tag>.png
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from '../slot.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const out = resolve(web, '../data/work/web/shots')
mkdirSync(out, { recursive: true })
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const q = arg('--q', '')
const name = arg('--out', 'spots')
const tag = arg('--tag', 'aft')
const times = arg('--time', 'afternoon').split(',')
const each = Number(arg('--each', 12))
const data = join(web, 'public/data')
const overlay = (new URLSearchParams(q).get('overlay') ?? '')
  .split(',')
  .filter((d) => d && existsSync(join(data, d, 'views.json')))
  .at(-1)
const views = JSON.parse(readFileSync(join(data, overlay ?? '', 'views.json')))
const ats = arg('--ats', '') ? JSON.parse(readFileSync(arg('--ats', ''))) : null
const list = ats ?? (process.argv[2] === 'all' ? views.map((v) => ({ id: v.id })) : process.argv[2].split(',').map((id) => ({ id })))
const unknown = list.filter((s) => !s.at && !views.some((v) => v.id === s.id))
if (unknown.length) {
  console.error('화각 목록에 없는 이름:', unknown.map((s) => s.id).join(', '))
  process.exit(2)
}

/** 자료를 다 받고 화면이 고르게 돌 때까지. 옮긴 직후에는 앞 자리의 준비됨이 남아 있어 조금 쉬고 본다 */
const settle = async (p) => {
  await p.waitForTimeout(1200)
  for (let i = 0; i < 2; i++) {
    await p
      .waitForFunction(() => window.__busan.ready && !window.__busan.info.inflight, null, { timeout: 40000, polling: 200 })
      .catch(() => console.log('   기다리다 그만둠'))
    await p.waitForTimeout(700)
  }
}
for (let k = 0; k < list.length; k += each) {
  const part = list.slice(k, k + each)
  const free = await takeSlot()
  const b = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
  })
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  p.on('pageerror', (e) => console.log('   pageerror', String(e).slice(0, 300)))
  p.on('console', (m) => m.type() === 'error' && console.log('   error', m.text().slice(0, 300)))
  const first = part[0].at ? 'gw_b' : part[0].id
  await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${first}&freeze&dpr=1&time=${times[0]}&${q}`)
  await p.waitForFunction(() => window.__busan?.ready, null, { timeout: 90000, polling: 250 }).catch(() => console.log('   첫 화면이 늦음'))
  for (const s of part) {
    const t0 = Date.now()
    await p.evaluate(({ id, at }) => {
      const b = window.__busan
      if (!at) return b.go(id)
      const [x, h, z, az, pitch, hfov] = at.split(',').map(Number)
      const c = b.camera
      const g = b.controls.groundAt(x, z)
      const [a, q] = [(az * Math.PI) / 180, (pitch * Math.PI) / 180]
      c.position.set(x, g + h, z)
      c.lookAt(x + Math.sin(a) * Math.cos(q) * 100, g + h - Math.sin(q) * 100, z - Math.cos(a) * Math.cos(q) * 100)
      c.fov = (2 * Math.atan(Math.tan(((hfov || 64) * Math.PI) / 360) / c.aspect) * 180) / Math.PI
      c.updateProjectionMatrix()
      c.updateMatrixWorld()
      b.placeLight()
    }, s)
    for (const t of times) {
      if (times.length > 1) await p.evaluate((t) => window.__busan.setTime(t), t)
      await settle(p)
      await p.screenshot({ path: join(out, `${name}_${s.id}_${tag}${times.length > 1 ? '_' + t : ''}.png`) })
    }
    const info = await p.evaluate(() => window.__busan.info)
    console.log(s.id, ((Date.now() - t0) / 1000).toFixed(1) + '초', `그리기 ${info.draws} 삼각형 ${info.triangles}`)
  }
  await b.close()
  free()
}
