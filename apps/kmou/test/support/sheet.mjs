// 여러 자리를 화면 하나로 차례로 찍어 한 장에 붙인다. 자리마다 화면을 새로 띄우는 shot.mjs보다 훨씬 빠르다.
// 실행: node test/support/sheet.mjs <이름> <자리.json> [--q "quality=high"] [--cols 3] [--w 640] [--h 400] [--pages 2] [--bare]
// 늘 같은 자리에서 견주려면 test/support/looks.json을 쓴다. 자리.json: [{ "name": "A1", "eye": [x, y, z], "look": [x, y, z], "fov": 75 }](fov는 없으면 50. 로드뷰와 견줄 자리는 scripts/roadview.py가 만든다). --bare = 나무를 감춘다(건물의 벽을 볼 때)
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const out = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'work/shots')
mkdirSync(out, { recursive: true })
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const [, , name, file] = process.argv
const views = JSON.parse(readFileSync(file, 'utf8'))
const W = Number(arg('--w', 640))
const H = Number(arg('--h', 400))
const cols = Number(arg('--cols', 3))
const pages = Math.min(Number(arg('--pages', 2)), views.length)
const args = ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb']
const shots = new Array(views.length)
const worker = async (k) => {
  const free = await takeSlot()
  const b = await chromium.launch({ channel: 'chrome', headless: true, args })
  try {
    const p = await b.newPage({ viewport: { width: W, height: H } })
    p.on('pageerror', (e) => console.log('오류', String(e).slice(0, 300)))
    // 셰이더가 깨지거나 기능 하나가 켜지지 못한 것은 화면만 봐서는 알기 어렵다
    const said = new Set()
    p.on('console', (m) => m.type() === 'error' && said.size < 5 && !said.has(m.text()) && said.add(m.text()) && console.log('콘솔', m.text().slice(0, 900)))
    await p.goto(`http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/?freeze&${arg('--q', 'quality=high')}`)
    const ready = () => p.waitForFunction(() => window.__kmou?.ready, null, { timeout: 60000, polling: 200 })
    await ready()
    await p.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)) { visibility: hidden !important }' })
    for (let i = k; i < views.length; i += pages) {
      await p.evaluate(
        ([e, l, bare, fov]) => {
          const m = window.__kmou
          m.camera.fov = fov
          m.camera.updateProjectionMatrix()
          if (bare) m.scene.traverse((o) => o.name === 'vegetation' && (o.visible = false))
          m.camera.position.set(...e)
          m.camera.lookAt(...l)
          m.camera.updateMatrixWorld()
          m.controls.sync()
        },
        [views[i].eye, views[i].look, process.argv.includes('--bare'), views[i].fov ?? 50],
      )
      await p.waitForTimeout(700)
      await ready()
      await p.waitForTimeout(500)
      shots[i] = (await p.screenshot({ type: 'jpeg', quality: 90 })).toString('base64')
    }
  } finally {
    await b.close()
    free()
  }
}
await Promise.all(Array.from({ length: pages }, (_, k) => worker(k)))
const b = await chromium.launch({ channel: 'chrome', headless: true })
const p = await b.newPage({ viewport: { width: W * cols, height: Math.ceil(views.length / cols) * H } })
await p.setContent(
  `<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${W}px)">${shots.map((s, i) => `<div style="position:relative;height:${H}px"><img src="data:image/jpeg;base64,${s}" style="display:block"><b style="position:absolute;left:4px;top:2px;font:16px sans-serif;color:#fff;text-shadow:0 0 3px #000">${views[i].name}</b></div>`).join('')}`,
)
await p.waitForTimeout(300)
await p.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 88 })
await b.close()
console.log(join(out, `${name}.jpg`), views.length)
