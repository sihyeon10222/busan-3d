// 처음 온 사람이 하는 일을 차례로 해 본다: 첫 화면에서 걷기, 둘러보기 중에 건물 찾기, 버스를 탄 채 층 고르기, 가로로 든 휴대폰의 정보 창, 자료 받기.
// 실행: node test/ui/flow.mjs [--only walk,tour,bus,wide,files,pace]   (개발 서버가 떠 있어야 한다)
import { chromium } from 'playwright-core'
import { cleanBuildings, cleanPoints } from '../../scripts/lib/public-names.mjs'
import { takeSlot } from '../support/slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const only = arg('--only', 'walk,tour,bus,wide,files,pace').split(',')
const base = `http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/`
const free = await takeSlot()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb'],
})
const fails = []
const check = (ok, what) => {
  console.log(ok ? '  통과' : '  실패', what)
  if (!ok) fails.push(what)
}
const open = async (size = { width: 1280, height: 800 }, more = {}) => {
  const p = await browser.newPage({ viewport: size, deviceScaleFactor: 1, ...more })
  p.on('pageerror', (e) => check(false, `오류: ${String(e).slice(0, 300)}`))
  await p.goto(`${base}?quality=low`)
  await p.waitForFunction(() => window.__kmou?.ready, null, { timeout: 90000, polling: 250 })
  return p
}
const eye = (p) => p.evaluate(() => window.__kmou.camera.position.toArray())
const above = (p) =>
  p.evaluate(() => {
    const k = window.__kmou
    const { x, y, z } = k.camera.position
    return y - k.ground.at(x, z)
  })
const find = async (p, name) => {
  await p.fill('input[type="search"], .search input, .top input', name)
  await p.waitForTimeout(200)
  await p.keyboard.press('Enter')
}
const place = (p) => p.evaluate(() => document.querySelector('.place:not([hidden])')?.textContent ?? '')

if (only.includes('walk')) {
  console.log('첫 화면에서 걷기')
  const p = await open()
  const walk = p.getByRole('button', { name: '걷기', exact: true })
  await walk.click()
  await p.waitForFunction(() => window.__kmou.controls.walking, null, { timeout: 15000 }).catch(() => {})
  await p.waitForTimeout(800)
  check(await p.evaluate(() => window.__kmou.controls.walking), '바다 위의 처음 자리에서 "걷기"를 누르면 가까운 땅에 내려선다')
  const h = await above(p)
  check(h > 1 && h < 2.6, `땅 위에 선다: 눈높이 ${h.toFixed(2)}m`)
  // 단추를 누른 직후라 초점이 단추에 있다
  await p.getByRole('button', { name: /걷는 중/ }).focus()
  const go = async (...keys) => {
    const a = await eye(p)
    for (const k of keys) await p.keyboard.down(k)
    await p.waitForTimeout(1500)
    for (const k of keys) await p.keyboard.up(k)
    const b = await eye(p)
    await p.waitForTimeout(500)
    return Math.hypot(a[0] - b[0], a[2] - b[2])
  }
  const slow = await go('ArrowUp')
  const fast = await go('Shift', 'ArrowUp')
  check(slow > 1, `단추에 초점이 있어도 방향키로 걷는다: ${slow.toFixed(1)}m`)
  check(fast > slow * 1.5, `Shift를 함께 누르면 뛴다: ${fast.toFixed(1)}m`)
  await p.close()
}
if (only.includes('tour')) {
  console.log('둘러보는 중에 건물 찾기')
  const p = await open()
  await p.evaluate(() => (window.__kmou.controls.seat = 0.5))
  await p
    .getByRole('button', { name: /둘러보기/ })
    .first()
    .click()
  await p.waitForTimeout(1500)
  check(await p.evaluate(() => window.__kmou.tour.active), '둘러보기가 시작된다')
  await find(p, '도서관')
  await p.waitForTimeout(6000)
  check(!(await p.evaluate(() => window.__kmou.tour.active)), '찾기로 건물을 고르면 둘러보기가 멈춘다')
  const [x, , z] = await eye(p)
  const far = Math.hypot(x - (1105 - 1352), z - 109)
  check(far < 220, `고른 건물 앞으로 간다: 도서관까지 ${far.toFixed(0)}m`)
  await p.keyboard.press('KeyF')
  await p.waitForTimeout(4000)
  const h = await above(p)
  check((await p.evaluate(() => window.__kmou.controls.walking)) && h < 3, `앉아 있던 값이 남지 않아 걷기를 켜면 땅으로 내려온다: 눈높이 ${h.toFixed(2)}m`)
  await p.close()
}
if (only.includes('bus')) {
  console.log('버스를 탄 채 층 고르기')
  const p = await open()
  const boarded = await p.evaluate(async () => {
    const k = window.__kmou
    const bus = k.scene.getObjectByName('campus-bus')
    // 정류장에 설 때까지 곁을 따라간다(정류장 사이가 멀어 오래 걸릴 수 있다)
    for (let t = 0; t < 1200; t++) {
      const a = bus.rotation.y
      const [x, z] = [bus.position.x + Math.sin(a) * 3.4, bus.position.z + Math.cos(a) * 3.4]
      k.camera.position.set(x, k.ground.at(x, z) + 1.7, z)
      k.camera.lookAt(bus.position.x, bus.position.y + 1.5, bus.position.z)
      k.controls.sync()
      k.controls.walking = true
      await new Promise((r) => setTimeout(r, 250))
      const b = document.querySelector('.prompt:not([hidden]) .primary')
      if (b && /버스/.test(b.textContent)) {
        b.click()
        return true
      }
    }
    return false
  })
  check(boarded, '정류장에 선 버스에 탄다')
  await p.waitForTimeout(1500)
  check(/버스/.test(await place(p)), `버스 안이다: "${await place(p)}"`)
  // 정보 창의 층 단추가 부르는 것을 그대로 부른다(이름표는 버스가 선 곳에 따라 보이지 않는다)
  await p.evaluate(async () => {
    const facts = await window.__kmou.features.find((f) => f.name === 'campus').about('B1')
    facts.levels[2].go()
  })
  await p.waitForFunction(() => /공학1관 3층/.test(document.querySelector('.place:not([hidden])')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => {})
  check(/공학1관 3층/.test(await place(p)), `고른 층에 들어선다(좌석으로 끌려가지 않는다): "${await place(p)}"`)
  await p.close()
}
if (only.includes('wide')) {
  console.log('가로로 든 휴대폰의 정보 창')
  const p = await open({ width: 812, height: 375 }, { hasTouch: true, isMobile: true })
  await p.evaluate(() => [...document.querySelectorAll('.label')].find((l) => l.textContent.includes('공학1관'))?.click())
  await p.waitForSelector('.card:not([hidden]) .floors button', { timeout: 8000 }).catch(() => {})
  const box = await p.evaluate(() => {
    const r = (s) => document.querySelector(s)?.getBoundingClientRect()
    const [c, s, t] = [r('.card'), r('.stick'), r('.top')]
    return {
      card: c && [c.left, c.top, c.right, c.bottom].map(Math.round),
      stick: s && [s.left, s.top, s.right, s.bottom].map(Math.round),
      top: t && Math.round(t.bottom),
      w: innerWidth,
      h: innerHeight,
    }
  })
  check(!!box.card && box.card[1] >= 0 && box.card[3] <= box.h && box.card[2] <= box.w, `정보 창이 화면 안에 있다 ${JSON.stringify(box)}`)
  check(!box.stick?.[2] || !box.card || box.card[0] >= box.stick[2] || box.card[3] <= box.stick[1], '정보 창이 조이스틱을 덮지 않는다')
  await p.close()
}
if (only.includes('pace')) {
  console.log('느린 기기')
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
  // 단계까지 낮추는 것은 '자동'을 고른 사람에게만 한다(docs/decisions.md의 기본 화질)
  await p.addInitScript(() => localStorage.setItem('kmou.graphics', JSON.stringify({ preset: 'auto', options: {} })))
  await p.goto(base)
  const ready = () => p.waitForFunction(() => window.__kmou?.ready, null, { timeout: 90000, polling: 250 })
  await ready()
  const now = () => p.evaluate(() => ({ preset: window.__kmou.preset, width: window.__kmou.renderer.domElement.width }))
  const first = await now()
  // 프레임마다 60ms를 버려 느린 기기를 흉내 낸다
  await p.evaluate(() => {
    const waste = () => {
      const t = performance.now()
      while (performance.now() - t < 60);
      requestAnimationFrame(waste)
    }
    waste()
  })
  await p.waitForTimeout(7000)
  const slow = await now()
  check(slow.width < first.width * 0.7, `느리면 해상도를 낮춘다: ${first.width} -> ${slow.width}`)
  await p.waitForFunction((was) => window.__kmou && window.__kmou.preset !== was, first.preset, { timeout: 30000, polling: 250 }).catch(() => {})
  await ready()
  check((await now()).preset !== first.preset, `그래도 느리면 한 단계 낮춰 다시 연다: ${first.preset} -> ${(await now()).preset}`)
  await p.close()
}
if (only.includes('files')) {
  console.log('자료 받기')
  for (const f of ['buildings', 'roads', 'coast', 'landuse', 'points', 'tags']) {
    const r = await fetch(`${base}data/osm/${f}.json`)
    const body = await r.text()
    let same = false
    try {
      JSON.parse(body)
      const { readFileSync } = await import('node:fs')
      const read = (p) => readFileSync(new URL(`../../campus/${p}.json`, import.meta.url), 'utf8')
      // 건물과 지점은 개인 상호를 지우고 낸다
      const clean = { buildings: (d) => cleanBuildings(d, JSON.parse(read('inventory')).facilities), points: cleanPoints }[f]
      same = body === (clean ? JSON.stringify(clean(JSON.parse(read(`osm/${f}`)))) : read(`osm/${f}`))
    } catch {
      same = false
    }
    check(r.ok && same, `${f}.json이 저장소의 것과 같다`)
  }
}
await browser.close()
free()
console.log(fails.length ? `실패 ${fails.length}개` : '모두 통과')
process.exit(fails.length ? 1 : 0)
