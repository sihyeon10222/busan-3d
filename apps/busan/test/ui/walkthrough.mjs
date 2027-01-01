// 조작 화면을 처음부터 끝까지 눌러 보며 확인한다. 실행: node test/ui/walkthrough.mjs [--q "features=none"] (개발 서버와 자료가 있어야 한다)
import { chromium } from 'playwright-core'
import { takeSlot } from '../support/slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const url = `http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?${arg('--q', 'features=none')}`
await takeSlot()
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] })
const log = []
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(ok ? '통과' : '실패', name, detail === '' ? '' : JSON.stringify(detail))
}

const open = async (options) => {
  const ctx = await b.newContext(options)
  const p = await ctx.newPage()
  p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.push(m.text().slice(0, 300)))
  p.on('pageerror', (e) => log.push(String(e).slice(0, 300)))
  await p.goto(url)
  await p.waitForFunction(() => window.__busan?.opened, null, { timeout: 90000, polling: 100 })
  const state = () =>
    p.evaluate(() => {
      const { director: d, controls: c, camera, look, governor } = window.__busan
      return {
        mode: d.mode,
        tour: d.player?.state,
        touring: d.touring,
        at: camera.position.toArray(),
        yaw: c.yaw,
        walking: c.walking,
        time: look.time,
        level: governor.level,
        panel: document.querySelector('.ui').dataset.panel,
      }
    })
  const until = (f, ms = 12000) =>
    p
      .waitForFunction(f, null, { timeout: ms, polling: 50 })
      .then(() => true)
      .catch(() => false)
  const free = () => until(() => window.__busan.director.mode === 'free')
  return { ctx, p, state, until, free }
}
const far = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2])

{
  const { ctx, p, state, until, free } = await open({ viewport: { width: 1280, height: 720 } })
  // 단추는 잠시 뒤 숨으므로 누르기 전에 마우스를 움직인다
  const click = async (name, exact = true) => {
    await p.mouse.move(600 + Math.random() * 40, 300)
    await p.getByRole('button', { name, exact }).click()
  }
  await free()
  const s0 = await state()
  check('첫 화면은 광안리 만', far(s0.at, [2600, 410, -2890]) < 1, s0.at)
  await click('장소')
  check('장소 창이 열린다', (await state()).panel === 'places')
  check('장소가 44곳', (await p.locator('.place').count()) === 44)
  await click(/^서면교차로/, false)
  check('고르면 날아간다', (await state()).mode === 'travel')
  await free()
  check('도착한 자리가 맞다', far((await state()).at, [-1564.593, 12.6, -4613.345]) < 0.1)
  await p.keyboard.press('Escape')
  check('Esc로 창이 닫힌다', !(await state()).panel)

  await p.keyboard.press('1')
  await until(() => window.__busan.director.mode === 'travel')
  await free()
  const s1 = await state()
  await p.mouse.move(600, 300)
  await p.mouse.down()
  await p.mouse.move(760, 300, { steps: 8 })
  await p.mouse.up()
  await p.waitForTimeout(500)
  check('끌면 왼쪽으로 돈다', (await state()).yaw > s1.yaw + 0.05)
  await p.mouse.wheel(0, -400)
  await p.waitForTimeout(900)
  const s2 = await state()
  check('휠로 다가간다', far(s2.at, s1.at) > 50, Math.round(far(s2.at, s1.at)))
  await p.mouse.dblclick(500, 420)
  check('두 번 누르면 날아간다', await until(() => window.__busan.director.mode === 'travel', 3000))
  await free()

  await p.mouse.move(610, 300)
  await p.getByText('밤', { exact: true }).click()
  check('시간대가 바뀐다', await until(() => window.__busan.look.time === 'night'))
  await p.getByText('한낮').click()
  await p.getByText('오후 5시 30분').click()
  check('이어서 눌러도 마지막 것이 된다', await until(() => window.__busan.look.time === 'golden'))
  const before = (await state()).at
  await p.keyboard.press('ArrowUp', { delay: 500 })
  const after = await state()
  check('시간대를 고른 뒤에도 방향키는 카메라를 움직인다', after.time === 'golden' && far(after.at, before) > 5)

  await click('자동 비행')
  check('투어가 시작된다', await until(() => window.__busan.director.mode === 'tour'))
  await click('태종대 구간으로')
  check('구간을 건너뛴다', await until(() => window.__busan.director.mode === 'tour' && window.__busan.director.player.time > 150))
  await p.keyboard.press('KeyW')
  check('손을 대면 넘겨받는다', (await state()).mode === 'free' && (await state()).tour === 'paused')
  await click('이어서 비행')
  check('이어서 비행한다', await until(() => window.__busan.director.mode === 'tour'))
  await click('멈추기')
  check('멈추기 단추', await until(() => window.__busan.director.mode === 'free'))
  await click('끝내기')
  check('투어가 끝난다', !(await state()).touring)

  await p.keyboard.press('2')
  await until(() => window.__busan.director.mode === 'travel')
  await free()
  await p.keyboard.press('KeyF')
  check('해변에서 걷기 시작', await until(() => window.__busan.controls.walking))
  await p.keyboard.press('KeyA', { delay: 1500 })
  const w = await p.evaluate(() => {
    const { camera, controls } = window.__busan
    return camera.position.y - controls.groundAt(camera.position.x, camera.position.z)
  })
  check('걸을 때 눈높이는 1.7m', Math.abs(w - 1.7) < 0.15, Number(w.toFixed(2)))
  await p.keyboard.press('KeyF')
  check('다시 날기', !(await state()).walking)

  await click('설정')
  await p.locator('.choices').getByText('낮음').click()
  check('낮은 화질로 바꾼다', (await state()).level === 4 && !(await p.evaluate(() => window.__busan.look.sun.castShadow)))
  await p.locator('.choices').getByText('높음').click()
  check('높은 화질로 바꾼다', (await state()).level === 0)
  await p.keyboard.press('KeyP')
  check('초당 프레임이 보인다', await p.locator('.fps').isVisible())
  await click('정보')
  check('출처 문구가 있다', (await p.locator('.credits').allInnerTexts()).join().includes('Contains modified Copernicus Sentinel data 2026'))
  await click('닫기')
  await p.mouse.move(400, 300)
  await p.waitForTimeout(5000)
  check('가만히 두면 화면이 비고 출처는 남는다', !(await p.locator('.plate').isVisible()) && (await p.locator('.credit').isVisible()))
  await p.keyboard.press('Tab')
  check('Tab을 누르면 다시 나온다', await p.locator('.plate').isVisible())
  await p.reload()
  await until(() => window.__busan?.opened, 60000)
  check('고른 화질을 기억한다', (await state()).level === 0)
  await ctx.close()
}

{
  const { ctx, p, state, free } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await free()
  const cdp = await ctx.newCDPSession(p)
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  const s0 = await state()
  await touch('touchStart', [[195, 300]])
  for (let i = 1; i < 9; i++) await touch('touchMove', [[195 + i * 10, 300]])
  await touch('touchEnd', [])
  await p.waitForTimeout(500)
  const s1 = await state()
  check('한 손가락으로 둘러본다', s1.yaw > s0.yaw + 0.05 && far(s1.at, s0.at) < 1)
  const pair = (d) => [
    [195 - d, 350],
    [195 + d, 350],
  ]
  await touch('touchStart', pair(30))
  for (let i = 1; i < 12; i++) await touch('touchMove', pair(30 + i * 8))
  await touch('touchEnd', [])
  await p.waitForTimeout(700)
  const s2 = await state()
  check('두 손가락을 벌리면 다가간다', far(s2.at, s1.at) > 50 && s2.at[1] < s1.at[1], Math.round(far(s2.at, s1.at)))
  const wide = await p.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.plate button, .time label')].every((n) => n.getBoundingClientRect().right <= innerWidth + 1),
  )
  check('휴대폰 너비에서 넘치는 단추가 없다', wide)
  await ctx.close()
}

check('콘솔 오류와 경고가 없다', log.length === 0, [...new Set(log)].slice(0, 5))
await b.close()
process.exit(bad ? 1 : 0)
