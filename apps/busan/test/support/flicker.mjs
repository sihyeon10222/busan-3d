// 화면이 깜빡이는지 잰다. 그린 프레임마다 화면을 32x18칸으로 줄여 모으고, 앞뒤 프레임과 혼자만 다른 칸(튀었다 돌아온 것)을 센다.
// 캔버스가 지워진 채 화면에 나간 프레임(blank)도 센다. 지운 뒤 같은 프레임 안에서 다시 그리면 세지 않는다.
// 실행: node flicker.mjs <이름> --views gw_b,seomyeon_C5 [--q "tier=0&time=noon"] [--sec 8] [--move] [--levels] [--shots]
//   --keys KeyW,ArrowLeft 그 키를 누른 채 잰다, --resize 창의 높이를 오르내린다(휴대폰의 주소창), --drag 마우스로 천천히 둘러보며 잰다, --tour 40 투어의 그 시각(초)부터 재생하며 잰다, --levels 2초마다 화질 칸을 오르내린다(자동 화질이 바꾸는 순간을 흉내 낸다)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, collect, flag, launch, opened, SHOTS, sleep, takeSlot, URL0 } from './move/lib.mjs'

const W = 32
const H = 18
const PROBE = `(() => {
  const P = (window.__flick = { on: false, rows: [], blank: 0, clears: 0, pics: [] })
  const small = document.createElement('canvas'); small.width = ${W * 10}; small.height = ${H * 10}
  const g = small.getContext('2d', { willReadFrequently: true })
  const big = document.createElement('canvas'); big.width = 640; big.height = 360
  const gb = big.getContext('2d')
  let seen = -1, dirty = false
  const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')
  Object.defineProperty(HTMLCanvasElement.prototype, 'width', { ...d, set(v) { if (this.__main) { dirty = true; P.clears += P.on ? 1 : 0 } d.set.call(this, v) } })
  const raf = window.requestAnimationFrame.bind(window)
  let last = 0
  window.requestAnimationFrame = (f) => raf((t) => {
    const b = window.__busan
    const before = b?.frames ?? -1
    if (b && !b.renderer.domElement.__main) b.renderer.domElement.__main = true
    const wasDirty = dirty
    dirty = false
    f(t)
    if (!b || b.frames === undefined) return
    const drew = b.frames !== before
    // 지워진 채로 이번에도 그리지 않았으면 빈 화면이 나간다
    if (!drew && wasDirty) dirty = true
    if (!P.on) { if (drew) dirty = false; return }
    if (!drew && dirty && t !== last) P.blank++
    last = t
    if (!drew) return
    const c = b.renderer.domElement
    // 한 번에 32x18로 줄이면 가는 선이 빠졌다 들었다 해서 떨리는 것처럼 잡힌다. 반씩 줄인 그림을 칸마다 평균한다
    g.imageSmoothingQuality = 'high'
    g.drawImage(c, 0, 0, ${W * 10}, ${H * 10})
    const px = g.getImageData(0, 0, ${W * 10}, ${H * 10}).data
    const row = new Array(${W * H}).fill(0)
    for (let y = 0, k = 0; y < ${H * 10}; y++) for (let x = 0; x < ${W * 10}; x++, k += 4) row[((y / 10) | 0) * ${W} + ((x / 10) | 0)] += (px[k] * 0.299 + px[k + 1] * 0.587 + px[k + 2] * 0.114) / 100
    // 그린 뒤에 지웠으면 그린 프레임인데도 비어 있다
    if (dirty && Math.max(...row) < 1) { P.blank++; return }
    dirty = false
    P.rows.push(row)
    if (P.keep) { gb.drawImage(c, 0, 0, 640, 360); P.pics.push(big.toDataURL('image/jpeg', 0.7)); if (P.pics.length > 90) P.pics.shift() }
  })
})()`

const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(arg('--dpr', 1)) })
const log = collect(p)
await p.addInitScript(PROBE)
await p.goto(`${URL0}?${arg('--q', 'tier=0')}`)
await opened(p)
await sleep(3000)
const out = []
for (const id of arg('--views', 'gw_b').split(',')) {
  await p.evaluate((v) => window.__busan.go(v), id)
  await sleep(1500)
  await p.waitForFunction(() => window.__busan.ready, null, { timeout: 120000, polling: 200 }).catch(() => 0)
  await sleep(4000)
  const keys = arg('--keys', '').split(',').filter(Boolean)
  for (const k of keys) await p.keyboard.down(k)
  const tour = Number(arg('--tour', -1))
  if (tour >= 0) {
    await p.evaluate(() => window.__busan.ui.handlers.tour.toggle())
    await p.waitForFunction(() => window.__busan.director.mode === 'tour', null, { timeout: 60000, polling: 100 })
    await p.evaluate((t) => (window.__busan.director.player.time = t), tour)
    await sleep(6000)
  }
  let stir = null
  if (flag('--drag')) {
    await p.mouse.move(900, 360)
    await p.mouse.down()
    let x = 900
    stir = setInterval(() => void p.mouse.move((x -= 1.5), 360).catch(() => 0), 33)
  }
  if (keys.length) await sleep(600)
  let wiggle = null
  if (flag('--resize')) {
    let h = 720
    wiggle = setInterval(() => void p.setViewportSize({ width: 1280, height: (h = h === 720 ? 664 : 720) }).catch(() => 0), 700)
  }
  const r = await p.evaluate(
    async ({ sec, levels, keep }) => {
      const P = window.__flick
      const B = window.__busan
      Object.assign(P, { on: true, rows: [], blank: 0, clears: 0, pics: [], keep })
      const auto = []
      const from = B.governor.level
      const t0 = performance.now()
      let i = 0
      // 자동 화질이 칸을 바꾸는 바로 그 자리(그린 직후)에서 바꾸게 한다
      const judge = B.governor.sample
      if (levels)
        B.governor.sample = () => {
          if ((performance.now() - t0) / 2000 < i + 1) return false
          B.governor.level = ++i % 2
          return true
        }
      while (performance.now() - t0 < sec * 1000) {
        await new Promise((r) => setTimeout(r, 50))
        if (auto.at(-1) !== B.governor.level) auto.push(B.governor.level)
      }
      P.on = false
      B.governor.sample = judge
      B.governor.level = from
      return { rows: P.rows, blank: P.blank, clears: P.clears, pics: P.pics, auto, ms: (performance.now() - t0) / P.rows.length }
    },
    { sec: Number(arg('--sec', 8)), levels: flag('--levels'), keep: flag('--shots') },
  )
  for (const k of keys) await p.keyboard.up(k)
  if (wiggle) clearInterval(wiggle)
  if (stir) (clearInterval(stir), await p.mouse.up())
  // 튐: 가운데 프레임이 앞뒤 둘과 같은 쪽으로 벗어난 만큼
  let worst = [0, 0, 0]
  const hit = new Map()
  let whole = 0
  for (let t = 1; t + 1 < r.rows.length; t++) {
    let sum = 0
    for (let i = 0; i < W * H; i++) {
      const a = r.rows[t][i] - r.rows[t - 1][i]
      const c = r.rows[t][i] - r.rows[t + 1][i]
      const j = a * c > 0 ? Math.min(Math.abs(a), Math.abs(c)) : 0
      sum += j
      if (j > worst[0]) worst = [j, i, t]
      if (j > 6) hit.set(i, (hit.get(i) ?? 0) + 1)
    }
    if (sum / (W * H) > 3) whole++
  }
  const means = r.rows.map((x) => x.reduce((a, c) => a + c, 0) / x.length)
  const sway = Math.max(...means) - Math.min(...means)
  const top = [...hit].sort((a, c) => c[1] - a[1]).slice(0, 4)
  const at = ([i, n]) => `(${i % W},${(i / W) | 0})x${n}`
  console.log(
    `${id} ${r.rows.length}장 ${r.ms.toFixed(1)}ms 빈프레임 ${r.blank} 지움 ${r.clears} 전체튐 ${whole} 칸튐 ${hit.size}칸 ${top.map(at).join(' ')} 가장 큰 튐 ${worst[0].toFixed(0)}@(${worst[1] % W},${(worst[1] / W) | 0}) 평균의 폭 ${sway.toFixed(1)} 화질칸 ${r.auto.join('>')}`,
  )
  if (flag('--shots')) {
    const n = r.pics.length
    const t = Math.max(0, Math.min(n - 3, worst[2] - (r.rows.length - n) - 1))
    for (let k = 0; k < 3; k++) writeFileSync(join(SHOTS, `flick_${process.argv[2]}_${id}_${k}.jpg`), Buffer.from(r.pics[t + k].split(',')[1], 'base64'))
  }
  out.push(r.blank)
}
log()
await b.close()
free()
