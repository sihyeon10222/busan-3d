// 화각을 띄워 화면을 찍는다. 실행: node test/support/shot.mjs gw_b,w4_nampo [--w 1280] [--q "time=night&ao=1"] [--out 이름] [--ref]
// 여러 화각을 주면 빈자리(slot.mjs, 컴퓨터 전체에서 넷)만큼씩 나눠 찍는다. --live면 freeze를 빼서 움직이는 채로 찍는다
// 결과: ../data/work/web/shots/<이름>_<화각>.png, --ref면 원본 렌더를 오른쪽에 붙인 <...>_cmp.png
// --at "동,지면 위 높이,남(three z),방위각(0=북 90=동),숙임 각[,가로 화각]": 화각 대신 아무 자리에서 찍는다(첫 인자의 화각은 처음 받을 타일의 기준).
//   숙임 각은 양수가 아래다. 노출과 색은 자유 이동 때처럼 그 자리의 값으로 맞춘다(placeLight)
// --tag 이름: 같은 화각을 여러 자리에서 찍을 때 파일 이름에 붙인다
// --q에 overlay=<폴더>가 있고 그 덮개가 views.json을 갖고 있으면 화각 목록도 거기서 읽는다(앱이 받는 것과 같은 파일)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const root = resolve(web, '..')
const out = join(root, 'data/work/web/shots')
mkdirSync(out, { recursive: true })
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const ids = process.argv[2].split(',')
const W = Number(arg('--w', 1280))
const q = arg('--q', '')
const name = arg('--out', 'a')
const at = arg('--at', '')
const tag = arg('--tag', '')
const atEval = () => {
  const [x, h, z, az, pitch, fov] = at.split(',').map(Number)
  return `(async()=>{const b=__busan,c=b.camera;await b.walkFloor?.ready(${x},${z});const g=b.controls.groundAt(${x},${z});c.position.set(${x},g+${h},${z});const a=${az}*Math.PI/180,p=${pitch}*Math.PI/180;c.lookAt(${x}+Math.sin(a)*Math.cos(p)*100,g+${h}-Math.sin(p)*100,${z}-Math.cos(a)*Math.cos(p)*100);${fov ? `c.fov=2*Math.atan(Math.tan(${fov}*Math.PI/360)/c.aspect)*180/Math.PI;c.updateProjectionMatrix();` : ''}c.updateMatrixWorld();b.placeLight?.()})()`
}
const data = join(web, 'public/data')
const listed = (dir) => existsSync(join(data, dir, 'overlay.json')) && JSON.parse(readFileSync(join(data, dir, 'overlay.json'))).files.includes('views.json')
// 덮개를 여럿 주면 앱은 뒤의 것을 쓴다
const overlay = (new URLSearchParams(q).get('overlay') ?? '').split(',').filter(Boolean).filter(listed).at(-1)
const views = JSON.parse(readFileSync(join(data, overlay ?? '', 'views.json')))
const unknown = ids.filter((id) => !views.some((v) => v.id === id))
if (unknown.length) {
  console.error(`화각 목록(${overlay ?? '기본'})에 없는 이름: ${unknown.join(', ')}`)
  process.exit(2)
}
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
let bad = 0
await Promise.all(
  ids.map(async (id) => {
    const free = await takeSlot(/(^|&)perf/.test(q))
    const v = views.find((x) => x.id === id)
    const H = Math.round(W * (v.aspect || 0.5625))
    const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
    const log = []
    p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.push(`${m.type()}: ${m.text().slice(0, 600)}`))
    p.on('pageerror', (e) => log.push('pageerror: ' + String(e).slice(0, 900)))
    const t0 = Date.now()
    await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${id}${process.argv.includes('--live') ? '' : '&freeze'}&dpr=1&${q}`)
    const ok = await p
      .waitForFunction(() => window.__busan?.ready, null, { timeout: Number(arg('--wait', 55000)), polling: 250 })
      .then(
        () => true,
        () => false,
      )
    if (at) {
      await p.evaluate(atEval())
      // 옮겨 간 자리의 타일과 구역을 받을 때까지 기다린다
      await p.waitForTimeout(2500)
      await p.waitForFunction(() => !window.__busan.info?.inflight, null, { timeout: 30000, polling: 250 }).catch(() => {})
      await p.waitForTimeout(1500)
    }
    if (arg('--eval', '')) {
      await p.evaluate(arg('--eval', ''))
      await p.waitForTimeout(1200)
    }
    const info = await p.evaluate(() => ({ ...(window.__busan?.info ?? {}), webgpu: window.__busan?.webgpu, frames: window.__busan?.frames }))
    if (!ok || !info.webgpu) bad++
    const f = join(out, `${name}_${id}${tag ? '_' + tag : ''}.png`)
    await p.screenshot({ path: f })
    console.log(id, ok ? '준비됨' : '시간 초과', ((Date.now() - t0) / 1000).toFixed(1) + '초', JSON.stringify(info))
    ;[...new Set(log)].slice(0, 12).forEach((l) => console.log('   ', l))
    if (process.argv.includes('--ref') && v.ref)
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        f,
        '-i',
        join(root, v.ref),
        '-filter_complex',
        `[1]scale=${W}:${H}[r];[0][r]hstack`,
        f.replace('.png', '_cmp.png'),
      ])
    await p.close()
    free()
  }),
)
await b.close()
process.exit(bad ? 1 : 0)
