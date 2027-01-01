// 휴대폰 크기에서 걷기 모드의 터치 이동 거리를 잰다. 실행: node mobile-walk.mjs ["tier=3&overlay=_v2/device"]
import { join } from 'node:path'
import { launch, SHOTS, sleep, takeSlot, URL0, waitOpened } from './lib.mjs'
const free = await takeSlot()
const b = await launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
const p = await ctx.newPage()
const cdp = await ctx.newCDPSession(p)
await p.goto(`${URL0}?view=nampo_C5&${process.argv[2] ?? ''}`)
console.log('열림', await waitOpened(p))
await sleep(2000)
const state = () =>
  p.evaluate(() => {
    const b = window.__busan
    return { walking: b.controls.walking, yaw: b.controls.yaw, pos: b.camera.position.toArray(), mode: b.director.mode }
  })
const touch = (type, pts) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i, radiusX: 8, radiusY: 8, force: 1 })) })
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
await p.touchscreen.tap(195, 200)
await sleep(600)
const r = await p.evaluate(() => {
  const e = [...document.querySelectorAll('.ui button')].find((x) => x.textContent.trim() === '걷기')
  const r = e.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
await p.touchscreen.tap(r.x, r.y)
await sleep(4000)
await p.waitForFunction(() => window.__busan.director.mode === 'free', null, { timeout: 15000 }).catch(() => {})
await sleep(800)
console.log('걷기 켠 뒤', JSON.stringify(await state()))
await p.screenshot({ path: join(SHOTS, 'device_m2_walk_on.png') })
const run = async (label, from, to, steps, ms) => {
  const a = await state()
  const t0 = Date.now()
  await gesture(from, to, steps, ms)
  await sleep(1500)
  const z = await state()
  const d = z.pos.map((v, i) => v - a.pos[i])
  const fwd = [-Math.sin(a.yaw), 0, -Math.cos(a.yaw)],
    right = [Math.cos(a.yaw), 0, -Math.sin(a.yaw)]
  console.log(
    JSON.stringify({
      label,
      ms: Date.now() - t0 - 1500,
      forward: +(d[0] * fwd[0] + d[2] * fwd[2]).toFixed(2),
      right: +(d[0] * right[0] + d[2] * right[2]).toFixed(2),
      dYawDeg: +(((z.yaw - a.yaw) * 180) / Math.PI).toFixed(1),
    }),
  )
}
await run(
  '걷기: 두 손가락 벌리기(0.3초)',
  [
    [165, 340],
    [225, 340],
  ],
  [
    [65, 340],
    [325, 340],
  ],
  20,
  16,
)
await run(
  '걷기: 두 손가락 천천히 벌리기(1.5초)',
  [
    [165, 340],
    [225, 340],
  ],
  [
    [65, 340],
    [325, 340],
  ],
  60,
  25,
)
await run(
  '걷기: 두 손가락 위로 끌기',
  [
    [155, 400],
    [235, 400],
  ],
  [
    [155, 280],
    [235, 280],
  ],
  20,
  16,
)
await run(
  '걷기: 두 손가락 오른쪽으로 끌기',
  [
    [105, 340],
    [165, 340],
  ],
  [
    [225, 340],
    [285, 340],
  ],
  20,
  16,
)
await run('걷기: 한 손가락 끌기', [[120, 340]], [[270, 340]], 20, 16)
await run(
  '걷기: 두 손가락 아래로 끌기(땅을 당김)',
  [
    [155, 280],
    [235, 280],
  ],
  [
    [155, 400],
    [235, 400],
  ],
  20,
  16,
)
// 화면 조이스틱: 앞으로 2초 누르고 있기
{
  const stick = await p.evaluate(() => {
    const r = document.querySelector('.stick')?.getBoundingClientRect()
    return r && r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
  })
  const lift = await p.evaluate(() => getComputedStyle(document.querySelector('.lift')).display)
  console.log('조이스틱', JSON.stringify(stick), '오르내림 단추', lift)
  if (stick) {
    const a = await state()
    await touch('touchStart', [[stick.x, stick.y]])
    await touch('touchMove', [[stick.x, stick.y - 44]])
    await sleep(2000)
    await p.screenshot({ path: join(SHOTS, 'device_m2_walk_stick.png') })
    await touch('touchEnd', [])
    await sleep(1200)
    const z = await state()
    const d = z.pos.map((v, i) => v - a.pos[i])
    console.log(
      JSON.stringify({
        label: '걷기: 조이스틱 앞으로 2초',
        forward: +(d[0] * -Math.sin(a.yaw) + d[2] * -Math.cos(a.yaw)).toFixed(2),
        right: +(d[0] * Math.cos(a.yaw) - d[2] * Math.sin(a.yaw)).toFixed(2),
      }),
    )
  }
}
await b.close()
free()
