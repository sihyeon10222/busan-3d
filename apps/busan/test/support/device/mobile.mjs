// 휴대폰 크기로 띄워 화면 배치와 터치 조작을 확인한다. 에뮬레이션이라 GPU는 이 맥의 것이다(배치와 입력만 본다).
// 실행: node mobile.mjs iphone|android|landscape|tablet [--q "..."]
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, collect, footprints, launch, MARK, SHOTS, sleep, takeSlot, tally, URL0, waitOpened, WORK } from './lib.mjs'
import { LEDGER, SNAP } from './page-side.mjs'

const DEVICES = {
  iphone: {
    width: 390,
    height: 844,
    dpr: 3,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  },
  android: {
    width: 412,
    height: 915,
    dpr: 2.625,
    ua: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  tablet: {
    width: 768,
    height: 1024,
    dpr: 2,
    ua: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  },
  landscape: {
    width: 844,
    height: 390,
    dpr: 3,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  },
}
const name = process.argv[2]
const d = DEVICES[name]
const q = arg('--q', '')
const free = await takeSlot()
const b = await launch(['--js-flags=--expose-gc', '--enable-precise-memory-info', MARK])
const ctx = await b.newContext({ viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, userAgent: d.ua })
const p = await ctx.newPage()
const log = collect(p)
await p.addInitScript(LEDGER)
const cdp = await ctx.newCDPSession(p)
// 화면 이름의 앞은 BUSAN_TAG(기본 device). 다른 담당의 화면을 덮어쓰지 않게 자기 이름을 준다
const shot = (tag) => p.screenshot({ path: join(SHOTS, `${process.env.BUSAN_TAG ?? 'device'}_m2_${name}_${tag}.png`) })
const out = { device: name, ...d, steps: [] }

const t0 = Date.now()
await p.goto(`${URL0}${q ? '?' + q : ''}`)
await sleep(1500)
await shot('0_loading')
const ok = await waitOpened(p)
out.openedSec = (Date.now() - t0) / 1000
out.opened = ok
// 시작 비행(5초)이 끝나 자유 비행이 될 때까지
await p
  .waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 20000, polling: 200 })
  .catch(() => (out.note = '시작 비행이 끝나지 않음'))
await sleep(1500)
await shot('1_opened')

out.env = await p.evaluate(() => ({
  inner: [innerWidth, innerHeight],
  dpr: devicePixelRatio,
  coarse: matchMedia('(pointer: coarse)').matches,
  hover: matchMedia('(hover: hover)').matches,
  maxTouchPoints: navigator.maxTouchPoints,
  deviceMemory: navigator.deviceMemory,
  webgpu: window.__busan.webgpu,
  tier: window.__busan.tier.tier,
  bench: window.__busan.tier.probe.benchMs,
  fov: window.__busan.camera.fov,
  hfov: window.__busan.camera.userData.hfov,
  aspect: window.__busan.camera.aspect,
  notices: [...document.querySelectorAll('.notice, [class*=notice]')].map((n) => n.textContent.trim()).filter(Boolean),
}))
out.snap = await p.evaluate(`${SNAP}(40)`)
out.proc = footprints()

// ---------- 배치: 누를 수 있는 것들의 크기와 겹침 ----------
const rects = () =>
  p.evaluate(() => {
    const vis = (e) => {
      const s = getComputedStyle(e)
      const r = e.getBoundingClientRect()
      return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0 && !e.closest('[hidden]')
    }
    const list = [...document.querySelectorAll('.ui button, .ui a, .ui input, .ui label, .ui [role=button]')].filter(vis).map((e) => {
      const r = e.getBoundingClientRect()
      return {
        text: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 14),
        cls: e.className.toString().slice(0, 30),
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
        font: getComputedStyle(e).fontSize,
      }
    })
    const off = list.filter((r) => r.x < 0 || r.y < 0 || r.x + r.w > innerWidth + 0.5 || r.y + r.h > innerHeight + 0.5)
    const plate = document.querySelector('.plate')?.getBoundingClientRect()
    return {
      count: list.length,
      small: list.filter((r) => r.w < 44 || r.h < 44),
      off,
      plate: plate && { y: Math.round(plate.y), h: Math.round(plate.height) },
      list,
    }
  })
await p.touchscreen.tap(d.width / 2, 120) // 판을 깨운다(하늘을 한 번 두드림)
await sleep(900)
await shot('1b_awake')
out.layout = await rects()

const tapCenter = async (text) => {
  const r = await p.evaluate((text) => {
    const e = [...document.querySelectorAll('.ui button')].find((x) => x.textContent.trim() === text)
    if (!e) return null
    const r = e.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, text)
  if (!r) return false
  await p.touchscreen.tap(r.x, r.y)
  return true
}
const opener = await p.evaluate(() => [...document.querySelectorAll('.plate__row button')].map((e) => e.textContent.trim()))
out.plateButtons = opener

// ---------- 터치 ----------
const state = () =>
  p.evaluate(() => {
    const b = window.__busan
    return {
      yaw: b.controls.yaw,
      pitch: b.controls.pitch,
      pos: b.camera.position.toArray(),
      mode: b.director.mode,
      h: b.camera.position.y - b.controls.groundAt(b.camera.position.x, b.camera.position.z),
    }
  })
const touch = (type, pts) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i, radiusX: 8, radiusY: 8, force: 1 })) })
/** from, to: 손가락마다의 [x, y]. 20걸음에 나눠 끈다. */
const gesture = async (from, to, steps = 20, ms = 16) => {
  await touch('touchStart', from)
  for (let i = 1; i <= steps; i++) {
    const k = i / steps
    await touch(
      'touchMove',
      from.map(([x, y], j) => [x + (to[j][0] - x) * k, y + (to[j][1] - y) * k]),
    )
    await sleep(ms)
  }
  await touch('touchEnd', [])
}
const deg = (r) => Math.round(((r * 180) / Math.PI) * 10) / 10
const run = async (label, from, to) => {
  const a = await state()
  await gesture(from, to)
  await sleep(1400)
  const z = await state()
  const fwd = [-Math.sin(a.yaw) * Math.cos(a.pitch), Math.sin(a.pitch), -Math.cos(a.yaw) * Math.cos(a.pitch)]
  const right = [Math.cos(a.yaw), 0, -Math.sin(a.yaw)]
  const dp = z.pos.map((v, i) => v - a.pos[i])
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  const step = {
    label,
    dYaw: deg(z.yaw - a.yaw),
    dPitch: deg(z.pitch - a.pitch),
    moved: Math.round(Math.hypot(...dp) * 10) / 10,
    forward: Math.round(dot(dp, fwd) * 10) / 10,
    right: Math.round(dot(dp, right) * 10) / 10,
    up: Math.round(dp[1] * 10) / 10,
    height: Math.round(a.h),
    mode: `${a.mode}->${z.mode}`,
  }
  out.steps.push(step)
  console.log(JSON.stringify(step))
}
const cx = d.width / 2
const cy = Math.round(d.height * 0.4)
const span = Math.min(150, d.width * 0.38)
// 두 번 두드리기(도시가 보이는 화면 가운데 아래)
{
  const a = await state()
  const ty = Math.round(d.height * 0.58)
  await p.touchscreen.tap(cx, ty)
  await sleep(140)
  await p.touchscreen.tap(cx, ty)
  await sleep(600)
  const mid = await state()
  await p.waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 15000, polling: 200 }).catch(() => {})
  await sleep(1200)
  const z = await state()
  const step = {
    label: '두 번 두드리기',
    moved: Math.round(Math.hypot(...z.pos.map((v, i) => v - a.pos[i]))),
    heightBefore: Math.round(a.h),
    heightAfter: Math.round(z.h),
    mode: `${a.mode}->${mid.mode}->${z.mode}`,
  }
  out.steps.push(step)
  console.log(JSON.stringify(step))
  await shot('3_after_double_tap')
}
await run('한 손가락 오른쪽으로 끌기', [[cx - span / 2, cy]], [[cx + span / 2, cy]])
await run('한 손가락 아래로 끌기', [[cx, cy - span / 2]], [[cx, cy + span / 2]])
await run(
  '두 손가락 벌리기',
  [
    [cx - 30, cy],
    [cx + 30, cy],
  ],
  [
    [cx - 130, cy],
    [cx + 130, cy],
  ],
)
await shot('2_after_pinch_out')
await run(
  '두 손가락 오므리기',
  [
    [cx - 130, cy],
    [cx + 130, cy],
  ],
  [
    [cx - 30, cy],
    [cx + 30, cy],
  ],
)
await run(
  '두 손가락 오른쪽으로 끌기',
  [
    [cx - 90, cy - 30],
    [cx - 30, cy + 30],
  ],
  [
    [cx + 30, cy - 30],
    [cx + 90, cy + 30],
  ],
)
await run(
  '두 손가락 위로 끌기',
  [
    [cx - 40, cy + 60],
    [cx + 40, cy + 60],
  ],
  [
    [cx - 40, cy - 60],
    [cx + 40, cy - 60],
  ],
)
await run('두 손가락 뒤 다시 한 손가락 끌기', [[cx - span / 2, cy]], [[cx + span / 2, cy]])
// ---------- 화면 조이스틱과 오르내림 단추 ----------
{
  const center = (sel) =>
    p.evaluate((sel) => {
      const e = document.querySelector(sel)
      const r = e?.getBoundingClientRect()
      return r && r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2, w: Math.round(r.width), h: Math.round(r.height) } : null
    }, sel)
  /** 손가락을 from에 대고 to로 옮긴 채 ms 동안 누르고 있다가 뗀다 */
  const hold = async (label, from, to, ms) => {
    const a = await state()
    await touch('touchStart', [from])
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', [[from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6]])
      await sleep(16)
    }
    await sleep(ms)
    const idle = await p.evaluate(() => document.querySelector('.ui').classList.contains('ui--idle'))
    await touch('touchEnd', [])
    await sleep(1200)
    const z = await state()
    const fwd = [-Math.sin(a.yaw) * Math.cos(a.pitch), Math.sin(a.pitch), -Math.cos(a.yaw) * Math.cos(a.pitch)]
    const right = [Math.cos(a.yaw), 0, -Math.sin(a.yaw)]
    const dp = z.pos.map((v, i) => v - a.pos[i])
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
    const step = {
      label,
      forward: Math.round(dot(dp, fwd) * 10) / 10,
      right: Math.round(dot(dp, right) * 10) / 10,
      up: Math.round(dp[1] * 10) / 10,
      dYaw: deg(z.yaw - a.yaw),
      height: Math.round(a.h),
      plateHidden: idle,
    }
    out.steps.push(step)
    console.log(JSON.stringify(step))
  }
  const stick = await center('.stick')
  const lifts = await p.evaluate(() =>
    [...document.querySelectorAll('.lift__button')].map((e) => {
      const r = e.getBoundingClientRect()
      return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2, w: Math.round(r.width), h: Math.round(r.height) } : null
    }),
  )
  out.pad = { stick, lifts }
  console.log('조이스틱', JSON.stringify(out.pad))
  if (stick) {
    await hold('조이스틱 앞으로 1초', [stick.x, stick.y], [stick.x, stick.y - 44], 1000)
    await hold('조이스틱 오른쪽으로 1초', [stick.x, stick.y], [stick.x + 44, stick.y], 1000)
    await shot('4_stick')
  }
  if (lifts[0]) await hold('올라가기 단추 1초', [lifts[0].x, lifts[0].y], [lifts[0].x, lifts[0].y], 1000)
  if (lifts[1]) await hold('내려가기 단추 1초', [lifts[1].x, lifts[1].y], [lifts[1].x, lifts[1].y], 1000)
}
{
  // 아래 판 위에서 두 손가락을 벌리면 페이지 자체가 확대되는지
  const plate = await p.evaluate(() => {
    const r = document.querySelector('.plate').getBoundingClientRect()
    return { y: r.y + r.height / 2 }
  })
  const before = await p.evaluate(() => ({ scale: visualViewport.scale, top: visualViewport.offsetTop, w: visualViewport.width }))
  await gesture(
    [
      [cx - 30, plate.y],
      [cx + 30, plate.y],
    ],
    [
      [cx - 150, plate.y],
      [cx + 150, plate.y],
    ],
  )
  await sleep(600)
  const after = await p.evaluate(() => ({ scale: visualViewport.scale, top: visualViewport.offsetTop, w: visualViewport.width }))
  await shot('5_pinch_on_plate')
  out.steps.push({ label: '아래 판 위에서 두 손가락 벌리기', before, after })
  console.log(JSON.stringify(out.steps.at(-1)))
  // 되돌린다
  await gesture(
    [
      [cx - 150, plate.y],
      [cx + 150, plate.y],
    ],
    [
      [cx - 30, plate.y],
      [cx + 30, plate.y],
    ],
  )
  await sleep(400)
  out.steps.push({ label: '되돌린 뒤 배율', after: await p.evaluate(() => visualViewport.scale) })
  // 방향 표시줄·시간 줄에서 한 손가락으로 끌면 카메라가 도는지(판이 입력을 가져가는지)
  const a = await state()
  await gesture([[cx - 60, plate.y]], [[cx + 60, plate.y]])
  await sleep(800)
  const z = await state()
  out.steps.push({ label: '아래 판 위에서 한 손가락 끌기', dYaw: deg(z.yaw - a.yaw) })
  console.log(JSON.stringify(out.steps.at(-1)))
}
// 화면 아래쪽 가장자리(홈 표시줄 자리)에서 끌면 판이 받는지 캔버스가 받는지
out.hitAtBottom = await p.evaluate(() => {
  const e = document.elementFromPoint(innerWidth / 2, innerHeight - 6)
  return e ? `${e.tagName}.${e.className.toString().slice(0, 30)}` : null
})

// ---------- 창 ----------
for (const [i, text] of opener.entries()) {
  if (!['장소', '설정', '도움말', '정보'].includes(text)) continue
  await p.touchscreen.tap(cx, cy) // 판을 깨운다
  await sleep(300)
  if (!(await tapCenter(text))) continue
  await sleep(900)
  await shot(`4_panel_${i}`)
  const panel = await p.evaluate(() => {
    const e = document.querySelector('.panel:not([hidden])')
    const all = [...document.querySelectorAll('.panel')].filter((x) => getComputedStyle(x).visibility !== 'hidden' && x.getBoundingClientRect().height > 0)
    const r = (all[0] ?? e)?.getBoundingClientRect()
    return r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), scrollH: (all[0] ?? e).scrollHeight } : null
  })
  out.steps.push({ label: `창 ${text}`, panel })
  await tapCenter(text)
  await sleep(500)
}

out.log = tally(log).slice(0, 12)
writeFileSync(join(WORK, `mobile_${name}.json`), JSON.stringify(out, null, 1))
const { layout, ...rest } = out
console.log(JSON.stringify({ ...rest, layout: { count: layout.count, small: layout.small, off: layout.off, plate: layout.plate } }, null, 1).slice(0, 6000))
await b.close()
free()
