// 건물 안을 돌아보고 눌러 보는 시험. 개발 서버(npm run dev)가 떠 있어야 한다.
// 실행: node test/ui/interiors.mjs [--q "quality=medium"] [--only walk,doors,act,views,things,signs,panel,ship,phone,webgl]
// 하는 일
//   views  방 종류마다 한 장씩 찍는다(낮, 늦은 오후, 밤, 실내등 끔) -> work/shots/in_*.png
//   walk   공학1관의 계단을 한 층 올라 복도로 나갔다가 다시 내려온다. 벽을 뚫는지도 본다
//   keys   자판(W, Shift)을 실제로 눌러 현문 사다리와 계단을 오른다. walk는 걸음 함수를 바로 부르고, 이쪽은 조작 전체를 거친다
//   act    앉기, 방의 불 끄기, 승강기로 층 옮기기를 실제로 누른다
//   things 자판기, 정수기, 블라인드, 영사막, 화이트보드를 눌러 할 일이 바뀌고 화면이 달라지는지 본다
//   signs  층 안내판과 게시판 앞에 마주 서기, 방 번호판과 시계를 바라볼 때의 이름
//   panel  건물을 눌러 정보 창을 열고, 층수와 출처를 보고, 고른 층으로 들어간다
//   ship   현문에서 주갑판의 문으로 들어가 계단으로 선교까지 걸어 오르고, 타륜과 레이더를 만진다
// 구간마다 화면을 따로 띄우므로 --only로 나눠 동시에 돌려도 된다(한 구간이 1분 안팎)
//   phone  휴대폰 크기에서 단추와 글자가 겹치는지 잰다
//   webgl  WebGPU 없이(낮음 단계) 방 안이 그려지는지 본다
// 실패하면 0이 아닌 값으로 끝난다. 자리는 public/data/campus의 층 파일에서 읽으므로 평면이 바뀌어도 따라간다.
import { mkdirSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MeshoptDecoder } from 'meshoptimizer'
import { chromium } from 'playwright-core'
import { takeSlot } from '../support/slot.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const out = join(root, 'work/shots')
mkdirSync(out, { recursive: true })
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const only = arg('--only', 'views,walk,doors,keys,act,things,signs,panel,ship,phone,webgl').split(',')
const base = `http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/`
const EYE = 1.7

/** 층 파일의 머리말 */
const head = (key, level) => {
  const b = gunzipSync(readFileSync(join(root, `public/data/campus/int_${key}_${level}.bin`)))
  return JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString('utf8'))
}
/** 캠퍼스 묶음 하나의 머리말 */
const head2 = (name) => {
  const b = gunzipSync(readFileSync(join(root, `public/data/campus/${name}.bin`)))
  return JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString('utf8'))
}
/** 방 하나를 구석에서 가운데로 보는 자리 */
const viewOf = (key, level, kind, pick = 0) => {
  const h = head(key, level)
  const rooms = h.rooms.filter((r) => r.kind === kind)
  const r = rooms[Math.min(pick, rooms.length - 1)]
  if (!r) return null
  const c = r.poly.reduce((s, p) => [s[0] + p[0] / r.poly.length, s[1] + p[1] / r.poly.length], [0, 0])
  const far = r.poly.reduce((best, p) => (Math.hypot(p[0] - c[0], p[1] - c[1]) > Math.hypot(best[0] - c[0], best[1] - c[1]) ? p : best))
  const [ox, , oz] = h.origin
  return {
    eye: [ox + c[0] + (far[0] - c[0]) * 0.7, h.y + 1.6, oz + c[1] + (far[1] - c[1]) * 0.7],
    at: [ox + c[0] - (far[0] - c[0]) * 0.5, h.y + 1.1, oz + c[1] - (far[1] - c[1]) * 0.5],
    center: [ox + c[0], h.y + EYE, oz + c[1]],
    room: r,
  }
}

/** 방의 문으로 막 들어서서 가운데를 보는 자리 */
const fromDoor = (key, level, v) => {
  const h = head(key, level)
  const d = h.doors.find((q) => q.a === v.room.id || q.b === v.room.id)
  // 문의 자리는 경첩이다. 문짝의 방향으로 반 폭 옮긴다
  const at = [h.origin[0] + d.p[0] + (Math.cos(d.yaw) * d.w) / 2, h.origin[2] + d.p[2] - (Math.sin(d.yaw) * d.w) / 2]
  const to = [v.center[0] - at[0], v.center[2] - at[1]]
  const n = 0.75 / Math.hypot(...to)
  return [
    [at[0] + to[0] * n, v.center[1], at[1] + to[1] * n],
    [v.center[0], v.center[1] - 0.45, v.center[2]],
  ]
}

await MeshoptDecoder.ready
/** 층에 놓인 원형 하나의 자리들(세계 좌표). front = 앞면이 보는 방향(x, z) */
const placed = (key, level, proto) => {
  const b = gunzipSync(readFileSync(join(root, `public/data/campus/int_${key}_${level}.bin`)))
  const n = b.readUInt32LE(4)
  const h = JSON.parse(b.subarray(8, 8 + n).toString('utf8'))
  const i = h.inst.find((q) => q.proto === proto)
  if (!i) return []
  const s = h.sections.find((q) => q.name === `inst${i.k}_xf`)
  const raw = new Uint8Array(s.count * 16)
  const src = b.subarray(8 + n + s.off, 8 + n + s.off + s.len)
  if (s.enc === 'mv') MeshoptDecoder.decodeVertexBuffer(raw, s.count, 16, src)
  else raw.set(src)
  const f = new Float32Array(raw.buffer)
  return Array.from({ length: s.count }, (_, j) => {
    const [x, y, z, a] = f.subarray(j * 4, j * 4 + 4)
    return { x: x + h.origin[0], y, z: z + h.origin[2], floor: h.y, front: [-Math.cos(a), Math.sin(a)] }
  })
}
/** 물건 앞 d(m)에 서서 up 높이를 본다 */
const facing = (q, d, up) => [
  [q.x + q.front[0] * d, q.floor + EYE, q.z + q.front[1] * d],
  [q.x, up, q.z],
]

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
const open = async (query, size = { width: 1280, height: 800 }, more = {}) => {
  const p = await browser.newPage({ viewport: size, deviceScaleFactor: 1, ...more })
  const errors = []
  p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
  await p.goto(`${base}?${query}`)
  await p.waitForFunction(() => window.__kmou?.ready, null, { timeout: 90000, polling: 250 })
  return { p, errors }
}
/** 카메라를 옮기고 그 자리의 방을 다 받을 때까지 기다린다 */
const go = async (p, eye, at, walking = false) => {
  await p.evaluate(
    ([e, a, w]) => {
      const k = window.__kmou
      k.camera.position.set(...e)
      k.camera.lookAt(...a)
      k.camera.updateMatrixWorld()
      k.controls.sync()
      k.controls.walking = w
    },
    [eye, at, walking],
  )
  await p.waitForTimeout(1200)
  await p.waitForFunction(() => window.__kmou.ready, null, { timeout: 60000, polling: 250 })
  await p.waitForTimeout(600)
}

/** 화면의 그림을 64 x 40으로 줄인 것. 노출이 저절로 따라오는 곳에서는 밝기가 아니라 그림이 바뀌었는지를 본다 */
const glance = (p) =>
  p.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => {
          const g = new OffscreenCanvas(64, 40).getContext('2d')
          g.drawImage(document.querySelector('canvas'), 0, 0, 64, 40)
          done([...g.getImageData(0, 0, 64, 40).data])
        }),
      ),
  )

/** 화면에 뜬 할 일과 이름 */
const asks = (p) =>
  p.evaluate(() => ({
    label: document.querySelector('.prompt:not([hidden]) .primary')?.textContent ?? '',
    note: document.querySelector('.prompt:not([hidden]) .note')?.textContent ?? '',
    place: document.querySelector('.place:not([hidden])')?.textContent ?? '',
  }))
/** 그 이름의 할 일이 뜰 때까지 기다린다. 떴으면 true */
const until = (p, pattern, ms = 9000) =>
  p
    .waitForFunction((s) => new RegExp(s).test(document.querySelector('.prompt:not([hidden])')?.textContent ?? ''), pattern, { timeout: ms, polling: 100 })
    .then(
      () => true,
      () => false,
    )
/** 화면의 평균 밝기. WebGPU 캔버스는 그린 그 프레임 안에서만 읽힌다. 앱이 그린 바로 뒤에 옮겨 그린다. box = 볼 자리(0~1) */
const brightness = (p, box = [0, 0, 1, 1]) =>
  p.evaluate(
    ([x, y, w, h]) =>
      new Promise((done) =>
        requestAnimationFrame(() => {
          const c = document.querySelector('canvas')
          const o = new OffscreenCanvas(64, 40)
          const g = o.getContext('2d')
          g.drawImage(c, c.width * x, c.height * y, c.width * w, c.height * h, 0, 0, 64, 40)
          const d = g.getImageData(0, 0, 64, 40).data
          let s = 0
          for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]
          done(s / (d.length / 4) / 3)
        }),
      ),
    box,
  )
const pick = (p, label) => p.evaluate((s) => [...document.querySelectorAll('.prompt .picks button')].find((b) => b.textContent === s)?.click(), label)

if (only.includes('views')) {
  console.log('방 종류마다 찍기')
  const { p, errors } = await open(`freeze&${arg('--q', 'quality=high')}`)
  const shots = [
    ['lecture', 'B1', 2, 'lecture'],
    ['office', 'B1', 3, 'office'],
    ['corridor', 'B1', 2, 'corridor'],
    ['dorm', 'D6', 1, 'dorm', 3],
    ['reading', 'B3a', 1, 'reading'],
    ['stacks', 'B3a', 2, 'stacks'],
    ['cafeteria', 'A11', 0, 'cafeteria'],
    ['court', 'A5', 0, 'court'],
    ['auditorium', 'D5', 0, 'auditorium'],
    ['wc', 'B1', 2, 'wc_m'],
  ]
  for (const [name, key, level, kind, pick] of shots) {
    const v = viewOf(key, level, kind, pick)
    check(!!v, `${key} ${level + 1}층에 ${kind} 방이 있다`)
    if (!v) continue
    // 화장실의 구석은 칸막이 속이다. 문으로 들어선 자리에서 본다
    if (kind.startsWith('wc')) await go(p, ...fromDoor(key, level, v))
    else await go(p, v.eye, v.at)
    await p.screenshot({ path: join(out, `in_${name}.png`) })
  }
  // 같은 강의실을 시간대와 실내등을 바꿔 가며
  const v = viewOf('B1', 2, 'lecture')
  await go(p, v.eye, v.at)
  for (const [name, time, lamps] of [
    ['golden', 'golden', 1],
    ['night', 'night', 1],
    ['night_off', 'night', 0],
    ['noon_off', 'noon', 0],
  ]) {
    await p.evaluate(
      ([t, l]) => {
        window.__kmou.setTime(t, true)
        for (const f of window.__kmou.features) f.setLamps?.(!!l)
      },
      [time, lamps],
    )
    await p.waitForTimeout(2500)
    await p.screenshot({ path: join(out, `in_lecture_${name}.png`) })
  }
  check(errors.length === 0, `그리는 동안 오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('doors')) {
  console.log('밖으로 난 문마다 걸어 들어갔다 나오기')
  const { p, errors } = await open('quality=low&nosound')
  const list = JSON.parse(readFileSync(join(root, 'public/data/campus/interior.json'), 'utf8')).buildings
  for (const b of list) {
    const h = head(b.key, 0)
    const shut = []
    for (const d of h.out ?? []) {
      const at = (r) => [h.origin[0] + d.p[0] + d.n[0] * r, h.origin[2] + d.p[2] + d.n[1] * r]
      // 맞은편에 벽이나 축대가 가까운 문은 물러설 자리가 좁다. 먼 데서부터 설 수 있는 자리를 찾는다
      let inside = false
      for (const far of [5, 3, 1.8]) {
        const [x, z] = at(far)
        const [x1, z1] = at(-1)
        const y = await p.evaluate(([a, c]) => window.__kmou.ground.at(a, c), [x, z])
        await go(p, [x, y + EYE, z], [x1, d.p[1] + EYE, z1], true)
        inside = await p.evaluate(
          async ([x0, z0, x, z, floor, eye]) => {
            const k = window.__kmou
            const V = k.camera.position.constructor
            let q = new V(x0, k.controls.floor(x0, z0) + eye, z0)
            let waits = 20
            for (let i = 0; i < 160; i++) {
              const r = Math.hypot(x - q.x, z - q.z)
              if (r < 0.2) break
              const s = Math.min(0.1, r)
              const nx = q.x + ((x - q.x) / r) * s
              const nz = q.z + ((z - q.z) / r) * s
              const to = k.controls.walk(q, new V(nx, k.controls.floor(nx, nz) + eye, nz)).clone()
              if (Math.hypot(to.x - q.x, to.z - q.z) < 0.01) {
                if (waits-- < 0) break
                await new Promise((t) => setTimeout(t, 150))
              }
              q = to
            }
            return Math.hypot(x - q.x, z - q.z) < 0.4 && Math.abs(q.y - eye - floor) < 0.25
          },
          [x, z, x1, z1, d.p[1], EYE],
        )
        if (inside) break
      }
      if (!inside) shut.push(at(0).map((v) => +v.toFixed(1)))
    }
    // 배는 현문 사다리로 오른다(ship)
    if (h.out) check(h.out.length > 0 && !shut.length, `${b.key} ${b.name}: 문 ${h.out.length}곳${shut.length ? `, 막힌 곳 ${JSON.stringify(shut)}` : ''}`)
  }
  check(!errors.length, `오류가 없다 ${errors.slice(0, 3).join(' | ')}`)
  await p.close()
}

if (only.includes('walk')) {
  console.log('계단을 오르내리고 벽에 부딪히기')
  const { p, errors } = await open(arg('--q', 'quality=low'))
  const h = head('B1', 2)
  const up = head('B1', 3)
  const [ox, , oz] = h.origin
  // 첫 계단실: 올라가는 줄과 돌아오는 줄이 차례로 적혀 있다
  const [r1, r2] = h.ramps
  const walkTo = (path) =>
    p.evaluate(
      async ([pts]) => {
        const k = window.__kmou
        const V = k.camera.position.constructor
        let q = k.camera.position.clone()
        let top = -1e9
        let low = 1e9
        // 위층을 아직 받는 중이면 걸음이 제자리에서 기다린다. 사람처럼 잠깐 기다렸다 다시 딛는다(모두 합쳐 10초까지)
        let waits = 40
        for (const t of pts)
          for (let i = 0; i < 400; i++) {
            const d = Math.hypot(t[0] - q.x, t[1] - q.z)
            if (d < 0.12) break
            const s = Math.min(0.1, d)
            const to = k.controls.walk(q, new V(q.x + ((t[0] - q.x) / d) * s, q.y, q.z + ((t[1] - q.z) / d) * s))
            if (to.distanceTo(q) < 1e-4 && waits > 0) {
              waits--
              await new Promise((r) => setTimeout(r, 250))
              continue
            }
            q = to
            top = Math.max(top, q.y)
            low = Math.min(low, q.y)
          }
        k.camera.position.copy(q)
        return { x: q.x, y: q.y, z: q.z, top, low }
      },
      [path],
    )
  // 줄 가운데로 걷는다(비탈의 다각형 가운데 선)
  const mid = (r) => [0, 1].map((i) => r.poly.reduce((s, q) => s + q[i] / 4, 0))
  const along = (r, t) => {
    const c = mid(r)
    const d = [r.b[0] - r.a[0], r.b[1] - r.a[1]]
    return [ox + c[0] + d[0] * (t - 0.5), oz + c[1] + d[1] * (t - 0.5)]
  }
  // 줄 가운데의 앞에서 시작한다. 비탈의 모서리(r1.a)는 벽에 꼭 붙은 점이라 벽 너머로 밀릴 수 있다
  const first = along(r1, -0.15)
  const ahead = along(r1, 1)
  await go(p, [first[0], h.y + EYE, first[1]], [ahead[0], h.y + EYE, ahead[1]], true)
  const a = await walkTo([along(r1, -0.15), along(r1, 1.2), along(r2, -0.2), along(r2, 1.25)])
  check(
    Math.abs(a.y - (up.y + EYE)) < 0.05,
    `계단으로 한 층을 오른다: 눈높이 ${a.y.toFixed(2)} (위층 ${(up.y + EYE).toFixed(2)}, 가장 높이 ${a.top.toFixed(2)})`,
  )
  const b = await walkTo([along(r2, 1.25), along(r2, -0.2), along(r1, 1.2), along(r1, -0.15)])
  check(Math.abs(b.y - (h.y + EYE)) < 0.05, `다시 내려온다: 눈높이 ${b.y.toFixed(2)} (아래층 ${(h.y + EYE).toFixed(2)})`)
  // 강의실 한가운데에서 사방으로 30m를 걸어도 방을 벗어나지 못하거나, 문으로만 나간다
  const v = viewOf('B1', 2, 'lecture')
  await go(p, v.center, v.at, true)
  const leaks = await p.evaluate(
    ([poly, o, doors]) => {
      const k = window.__kmou
      const V = k.camera.position.constructor
      const inside = (x, z) => {
        let hit = false
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, zi] = poly[i]
          const [xj, zj] = poly[j]
          if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit
        }
        return hit
      }
      let out = 0
      for (let n = 0; n < 16; n++) {
        const a = (n / 16) * Math.PI * 2
        let q = k.camera.position.clone()
        for (let i = 0; i < 100; i++) {
          q = k.controls.walk(q, new V(q.x + Math.cos(a) * 0.3, q.y, q.z + Math.sin(a) * 0.3))
          if (inside(q.x - o[0], q.z - o[2])) continue
          // 처음 방을 벗어난 자리가 문 곁이 아니면 벽을 뚫은 것이다
          if (!doors.some((d) => Math.hypot(d.p[0] + o[0] - q.x, d.p[2] + o[2] - q.z) < d.w + 0.6)) out++
          break
        }
      }
      return out
    },
    [v.room.poly, h.origin, h.doors],
  )
  check(leaks === 0, `강의실에서 16방향으로 30m를 걸어 문이 아닌 곳으로 나간 것 ${leaks}개`)
  // 실습선: 현문 사다리의 아래 끝에서 위 끝으로 걸어 갑판에 오른다
  const sh = head2('ships')
  const ship = sh.ships[0]
  const foot = [sh.origin[0] + ship.gang.a[0], sh.origin[2] + ship.gang.a[1]]
  const topEnd = [sh.origin[0] + ship.gang.b[0], sh.origin[2] + ship.gang.b[1]]
  const dir = [topEnd[0] - foot[0], topEnd[1] - foot[1]]
  const gy = await p.evaluate(([x, z]) => window.__kmou.ground.at(x, z), foot)
  await go(p, [foot[0] - dir[0] * 0.05, gy + EYE, foot[1] - dir[1] * 0.05], [topEnd[0], gy + EYE, topEnd[1]], true)
  const on = await walkTo([
    [foot[0] + dir[0] * 0.5, foot[1] + dir[1] * 0.5],
    [topEnd[0] + dir[0] * 0.25, topEnd[1] + dir[1] * 0.25],
  ])
  check(Math.abs(on.y - (ship.y + EYE)) < 0.1, `${ship.name}: 현문 사다리로 갑판에 오른다: 눈높이 ${on.y.toFixed(2)} (갑판 ${(ship.y + EYE).toFixed(2)})`)
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('keys')) {
  console.log('자판으로 실제로 걷기(조작의 걸음 경로를 그대로 탄다)')
  const { p, errors } = await open(arg('--q', 'quality=low'))
  /** 한 점을 보고 서서 W(뛰려면 Shift도)를 누른 채 기다린다 */
  const hold = async (from, toward, ms, run = false) => {
    await go(p, from, toward, true)
    if (run) await p.keyboard.down('Shift')
    await p.keyboard.down('w')
    await p.waitForTimeout(ms)
    await p.keyboard.up('w')
    if (run) await p.keyboard.up('Shift')
    await p.waitForTimeout(500)
    return p.evaluate(() => window.__kmou.camera.position.toArray())
  }
  // 실습선: 부두에서 현문 사다리를 따라 W만 눌러 갑판에 오른다
  const sh = head2('ships')
  const ship = sh.ships[0]
  const foot = [sh.origin[0] + ship.gang.a[0], sh.origin[2] + ship.gang.a[1]]
  const end = [sh.origin[0] + ship.gang.b[0], sh.origin[2] + ship.gang.b[1]]
  const d = [end[0] - foot[0], end[1] - foot[1]]
  const gy = await p.evaluate(([x, z]) => window.__kmou.ground.at(x, z), [foot[0] - d[0] * 0.15, foot[1] - d[1] * 0.15])
  const deck = await hold([foot[0] - d[0] * 0.15, gy + EYE, foot[1] - d[1] * 0.15], [end[0], gy + EYE, end[1]], 5000)
  check(Math.abs(deck[1] - (ship.y + EYE)) < 0.15, `W로 현문 사다리를 올라 갑판에 선다: 눈높이 ${deck[1].toFixed(2)} (갑판 ${(ship.y + EYE).toFixed(2)})`)
  // 계단: 올라가는 줄의 아래에서 위를 보고 뛰어 오른다. 가운데 참에 닿아야 한다
  const h = head('B1', 2)
  const [ox, , oz] = h.origin
  const r1 = h.ramps[0]
  const c = [0, 1].map((i) => r1.poly.reduce((t, q) => t + q[i] / 4, 0))
  const dir = [r1.b[0] - r1.a[0], r1.b[1] - r1.a[1]]
  const at = (t) => [ox + c[0] + dir[0] * (t - 0.5), 0, oz + c[1] + dir[1] * (t - 0.5)]
  const start = at(-0.2)
  const top = at(1.1)
  for (const run of [false, true]) {
    const got = await hold([start[0], h.y + EYE, start[2]], [top[0], h.y + EYE, top[2]], run ? 900 : 1800, run)
    check(
      Math.abs(got[1] - (r1.y1 + EYE)) < 0.2,
      `${run ? 'Shift+W로 뛰어' : 'W로 걸어'} 계단 한 줄을 올라 참에 선다: 눈높이 ${got[1].toFixed(2)} (참 ${(r1.y1 + EYE).toFixed(2)})`,
    )
  }
  // 필로티: 건물의 외곽선 안이지만 벽이 없다. 밑으로 걸어 반대쪽으로 빠져나가고, 그동안 바깥으로 친다
  const plan = JSON.parse(readFileSync(join(root, 'public/data/campus/interior.json'), 'utf8')).buildings
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const span = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
  // 네모난 트인 1층을 짧은 쪽으로 건넌다. 기둥에 걸리면 자리를 옮겨 본다
  const under = plan.flatMap((b) => (b.open ?? []).filter((o) => o.ring.length === 4 && o.y0 - b.levels[0].y < 1).map((o) => ({ b, q: o.ring })))
  let best = { through: -1 }
  let near
  let far
  let to
  let floor
  walk: for (const { b, q } of under)
    for (const t of [0.42, 0.25, 0.6]) {
      const long = span(q[0], q[1]) > span(q[1], q[2]) ? q : [q[1], q[2], q[3], q[0]]
      near = mix(long[0], long[1], t)
      far = mix(long[3], long[2], t)
      to = mix(near, far, 1.15)
      floor = b.levels[0].y
      const from = mix(near, far, -0.15)
      const out = await hold([from[0], floor + EYE, from[1]], [to[0], floor + EYE, to[1]], 2500, true)
      const through = ((out[0] - near[0]) * (far[0] - near[0]) + (out[2] - near[1]) * (far[1] - near[1])) / span(near, far) ** 2
      if (through > best.through) best = { through, key: b.key, y: out[1] - floor }
      if (through > 1 && Math.abs(out[1] - floor - EYE) < 1) break walk
    }
  check(best.through > 1, `필로티 밑을 걸어 지나간다: ${best.key} 폭의 ${(best.through * 100).toFixed(0)}%, 눈높이 ${best.y?.toFixed(2)}`)
  const mid = mix(near, far, 0.5)
  await go(p, [mid[0], floor + EYE, mid[1]], [to[0], floor + EYE, to[1]], true)
  check(!(await p.evaluate(() => window.__kmou.features.some((f) => f.indoors?.()))), '필로티 밑은 실내가 아니다')
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('act')) {
  console.log('앉기, 방의 불, 승강기')
  const { p, errors } = await open(arg('--q', 'quality=medium'))
  const h = head('B1', 2)
  const v = viewOf('B1', 2, 'lecture')
  // 의자 하나 바로 옆으로 간다
  const chair = h.inst.find((i) => i.proto === 'chair')
  check(!!chair && chair.count > 10, `강의실 층에 의자가 놓여 있다(${chair?.count})`)
  await go(p, v.center, v.at, true)
  const seat = await p.evaluate(() => {
    const k = window.__kmou
    const prompts = []
    const V = k.camera.position.constructor
    // 방 안을 0.5m 격자로 훑어 "앉기"가 뜨는 자리를 찾는다
    const c = k.camera.position.clone()
    for (let dx = -6; dx <= 6; dx += 0.5)
      for (let dz = -6; dz <= 6; dz += 0.5) {
        k.camera.position.set(c.x + dx, c.y, c.z + dz)
        for (const f of k.features) f.update?.(0.3, 0)
        const pr = k.features.map((f) => f.prompt?.()).find(Boolean)
        if (pr?.label === '앉기') return { x: c.x + dx, z: c.z + dz, label: pr.label, V: !!V, n: prompts.length }
      }
    k.camera.position.copy(c)
    return null
  })
  check(!!seat, '의자 옆에서 "앉기"가 뜬다')
  if (seat) {
    await p.waitForTimeout(700)
    const before = await p.evaluate(() => window.__kmou.camera.position.y)
    await p.keyboard.press('e')
    await p.waitForTimeout(500)
    const sat = await p.evaluate(() => ({ y: window.__kmou.camera.position.y, seated: window.__kmou.controls.seat > 0 }))
    check(sat.seated && sat.y < before - 0.3, `E를 누르면 앉는다: 눈높이 ${before.toFixed(2)} -> ${sat.y.toFixed(2)}`)
    await p.waitForTimeout(600)
    const after = (await asks(p)).label
    check(!/앉기/.test(after) && after !== '', `앉은 동안에는 제 의자가 아니라 다른 할 일이 뜬다: "${after}"`)
    await p.keyboard.down('w')
    await p.waitForTimeout(900)
    await p.keyboard.up('w')
    const stood = await p.evaluate(() => ({ y: window.__kmou.camera.position.y, seated: window.__kmou.controls.seat > 0 }))
    check(!stood.seated && Math.abs(stood.y - before) < 0.1, `움직이면 일어선다: 눈높이 ${stood.y.toFixed(2)}`)
  }
  // 방의 불: 의자에서 떨어진 자리(칠판 앞)에서
  await go(p, [v.center[0], v.center[1], v.center[2]], v.at, true)
  const spot = await p.evaluate(() => {
    const k = window.__kmou
    const c = k.camera.position.clone()
    for (let dx = -7; dx <= 7; dx += 0.5)
      for (let dz = -7; dz <= 7; dz += 0.5) {
        k.camera.position.set(c.x + dx, c.y, c.z + dz)
        for (const f of k.features) f.update?.(0.3, 0)
        const pr = k.features.map((f) => f.prompt?.()).find(Boolean)
        if (pr?.label === '이 방 불 끄기') return true
      }
    k.camera.position.copy(c)
    return false
  })
  check(spot, '방 안에서 "이 방 불 끄기"가 뜬다')
  if (spot) {
    await p.waitForTimeout(900)
    await p.screenshot({ path: join(out, 'in_act_lamp_on.png') })
    const lum = () =>
      p.evaluate(
        () =>
          // WebGPU 캔버스는 그린 그 프레임 안에서만 읽힌다. 앱이 그린 바로 뒤에 옮겨 그린다
          new Promise((done) =>
            requestAnimationFrame(() => {
              const o = new OffscreenCanvas(64, 40)
              const g = o.getContext('2d')
              g.drawImage(document.querySelector('canvas'), 0, 0, 64, 40)
              const d = g.getImageData(0, 0, 64, 40).data
              let s = 0
              for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]
              done(s / (d.length / 4) / 3)
            }),
          ),
      )
    await p.evaluate(() => window.__kmou.setTime('night', true))
    await p.waitForTimeout(2500)
    const on = await lum()
    await p.keyboard.press('e')
    await p.waitForTimeout(2500)
    const off = await lum()
    await p.screenshot({ path: join(out, 'in_act_lamp_off.png') })
    const label = await p.evaluate(() => document.querySelector('.prompt')?.textContent)
    check(off < on * 0.8 && /켜기/.test(label ?? ''), `밤에 E를 누르면 방이 어두워진다: 화면 밝기 ${on.toFixed(1)} -> ${off.toFixed(1)}, 단추 "${label}"`)
    await p.keyboard.press('e')
    await p.evaluate(() => window.__kmou.setTime('noon', true))
  }
  // 승강기
  const g = head('B1', 0)
  const e = g.elevators[0]
  const front = [g.origin[0] + e.p[0] + e.n[0] * 0.9, g.y + EYE, g.origin[2] + e.p[2] + e.n[1] * 0.9]
  await go(p, front, [front[0] - e.n[0] * 4, front[1], front[2] - e.n[1] * 4], true)
  await p.waitForTimeout(800)
  const label = await p.evaluate(() => document.querySelector('.prompt')?.textContent)
  check(/승강기/.test(label ?? ''), `승강기 앞에서 단추가 뜬다: "${label}"`)
  await p.keyboard.press('e')
  await p.waitForTimeout(300)
  // 층을 받아 붙이는 동안의 끊김을 잰다: 프레임 사이가 가장 길었던 때
  await p.evaluate(() => {
    const t = (window.__gaps = [])
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      t.push(now - last)
      last = now
      if (t.length < 2000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await p.evaluate(() => [...document.querySelectorAll('.prompt .picks button')].find((b) => b.textContent === '5층')?.click())
  await p.waitForFunction((y) => Math.abs(window.__kmou.camera.position.y - y) < 0.1, head('B1', 4).y + EYE, { timeout: 30000 }).catch(() => {})
  const rode = await p.evaluate(() => ({ y: window.__kmou.camera.position.y, place: document.querySelector('.place')?.textContent }))
  await p.waitForTimeout(700)
  const place = await p.evaluate(() => document.querySelector('.place')?.textContent)
  const gaps = await p.evaluate(() => window.__gaps.slice(2))
  const worst = Math.max(...gaps)
  console.log(`  층을 옮기는 동안 가장 긴 프레임 ${worst.toFixed(0)}ms, 50ms 넘은 프레임 ${gaps.filter((g) => g > 50).length}개 / ${gaps.length}`)
  check(worst < 400, `층을 받는 동안 화면이 0.4초 넘게 멈추지 않는다(${worst.toFixed(0)}ms)`)
  check(Math.abs(rode.y - (head('B1', 4).y + EYE)) < 0.1 && /5층/.test(place ?? ''), `5층을 고르면 5층으로 간다: 눈높이 ${rode.y.toFixed(2)}, "${place}"`)
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('things')) {
  console.log('자판기, 정수기, 블라인드, 영사막, 화이트보드')
  const { p, errors } = await open(arg('--q', 'quality=medium&noae'))
  const [seller] = placed('A11', 0, 'vending')
  await go(p, ...facing(seller, 1.6, seller.floor + 1.3), true)
  check(await until(p, '음료 고르기'), '자판기 앞에서 "음료 고르기"가 뜬다')
  await p.keyboard.press('e')
  await p.waitForTimeout(300)
  await pick(p, '캔커피')
  check(await until(p, '음료 꺼내기'), '음료를 고르면 떨어지고 "음료 꺼내기"로 바뀐다')
  await p.screenshot({ path: join(out, 'in_thing_vending.png') })
  await p.keyboard.press('e')
  check(await until(p, '음료 고르기'), '꺼내 마시면 다시 고를 수 있다')
  const [tap] = placed('A11', 0, 'dispenser')
  await go(p, ...facing(tap, 1.2, tap.floor + 1), true)
  await p.keyboard.press('e')
  await p.waitForTimeout(300)
  await pick(p, '냉수')
  await p.waitForTimeout(1200)
  await p.screenshot({ path: join(out, 'in_thing_water.png') })
  check(await until(p, '물 마시기'), '정수기에서 물을 받는다')
  // 강의실: 교탁에서 영사막을 내리고, 창 앞에서 블라인드를 내린다
  const [desk] = placed('B1', 2, 'podium')
  const [sheet] = placed('B1', 2, 'screen_case')
  await go(p, [desk.x + sheet.front[0] * 1.1, desk.floor + EYE, desk.z + sheet.front[1] * 1.1], [desk.x, desk.floor + 1.1, desk.z], true)
  check(await until(p, '스크린 내리'), '교탁 앞에서 "스크린 내리고 화면 켜기"가 뜬다')
  const far = facing(sheet, 6, sheet.floor + 1.7)
  await p.keyboard.press('e')
  await go(p, ...far, true)
  await p.waitForTimeout(4500)
  await p.screenshot({ path: join(out, 'in_thing_screen.png') })
  const lit = await brightness(p, [0.42, 0.42, 0.16, 0.1])
  await go(p, [desk.x + sheet.front[0] * 1.1, desk.floor + EYE, desk.z + sheet.front[1] * 1.1], [desk.x, desk.floor + 1.1, desk.z], true)
  await until(p, '스크린 올리기')
  await p.keyboard.press('e')
  await p.waitForTimeout(4500)
  await go(p, ...far, true)
  const plain = await brightness(p, [0.42, 0.42, 0.16, 0.1])
  check(Math.abs(lit - plain) > 6, `막이 내려오면 화면이 켜진다: 가운데의 밝기 ${plain.toFixed(1)} -> ${lit.toFixed(1)}`)
  // 얕은 강의실: 프로젝터를 당겨 달아 렌즈가 제 방 안에 있다
  const upper = head('B1', 4)
  const within = (poly, x, z) =>
    poly.reduce((hit, [xi, zi], i) => {
      const [xj, zj] = poly[(i + poly.length - 1) % poly.length]
      return zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi ? !hit : hit
    }, false)
  const lenses = placed('B1', 4, 'mark_lens')
  const astray = lenses.filter((q) => !upper.rooms.some((r) => r.kind === 'lecture' && within(r.poly, q.x - upper.origin[0], q.z - upper.origin[2])))
  const throws = placed('B1', 4, 'screen_case').map((q) => Math.min(...lenses.map((m) => Math.hypot(m.x - q.x, m.z - q.z))))
  check(
    lenses.length === throws.length && astray.length === 0,
    `공학1관 5층의 렌즈 ${lenses.length}개가 모두 강의실 안에 있다(영사 거리 ${Math.min(...throws).toFixed(2)}~${Math.max(...throws).toFixed(2)}m)`,
  )
  const [board] = placed('B1', 2, 'mark_board')
  await go(p, ...facing(board, 1.5, board.y), true)
  const first = (await asks(p)).label
  check(/화이트보드/.test(first), `칠판 앞에서 할 일이 뜬다: "${first}"`)
  await p.keyboard.press('e')
  check(await until(p, /지우기/.test(first) ? '쓰기' : '지우기'), '쓰고 지울 수 있다')
  let shade = null
  for (const w of placed('B1', 2, 'mark_blind').slice(0, 12)) {
    await go(p, ...facing(w, 1.05, w.floor + 1.55), true)
    if (/블라인드/.test((await asks(p)).label)) {
      shade = w
      break
    }
  }
  check(!!shade, '창 앞에서 블라인드의 할 일이 뜬다')
  if (shade) {
    if (/올리기/.test((await asks(p)).label)) {
      await p.keyboard.press('e')
      await p.waitForTimeout(4000)
    }
    const open_ = await glance(p)
    await p.keyboard.press('e')
    check(await until(p, '블라인드 올리기'), '누르면 "블라인드 올리기"로 바뀐다')
    await p.waitForTimeout(4000)
    const shut = await glance(p)
    const moved = open_.reduce((n, v, i) => n + Math.abs(v - shut[i]), 0) / open_.length
    await p.screenshot({ path: join(out, 'in_thing_blind.png') })
    check(moved > 6, `블라인드를 내리면 창밖이 가려진다: 화소마다 평균 ${moved.toFixed(1)} 바뀜`)
  }
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('signs')) {
  console.log('층 안내판, 게시판, 방 번호판, 시계')
  const { p, errors } = await open(arg('--q', 'quality=medium'))
  // 승강기에서 내린 자리에서 옆의 안내판을 바라보면 안내판이, 문을 바라보면 승강기가 뽑힌다
  const lift = head('B1', 2).elevators[0]
  const out3 = [head('B1', 2).origin[0] + lift.p[0] + lift.n[0] * 0.9, head('B1', 2).y + EYE, head('B1', 2).origin[2] + lift.p[2] + lift.n[1] * 0.9]
  const near = placed('B1', 2, 'directory').sort((a, b) => Math.hypot(a.x - out3[0], a.z - out3[2]) - Math.hypot(b.x - out3[0], b.z - out3[2]))[0]
  await go(p, out3, [near.x, near.y, near.z], true)
  check(await until(p, '층 안내 보기'), `승강기에서 내린 자리에서 안내판을 보면 "${(await asks(p)).label}"`)
  await go(p, out3, [out3[0] - lift.n[0] * 4, out3[1], out3[2] - lift.n[1] * 4], true)
  check(await until(p, '승강기 타기'), `그 자리에서 문을 보면 "${(await asks(p)).label}"`)
  for (const [proto, label, w, h] of [
    ['directory', '층 안내 보기', 0.76, 0.94],
    ['notice_board', '게시판 보기', 1.8, 0.96],
  ]) {
    const q = placed('B1', 2, proto).at(-1)
    // 읽는 자리에서 옆으로 비켜 선다. 이미 그 자리면 할 일이 뜨지 않는다
    const [stand, look] = facing(q, 1.3, q.y)
    await go(p, [stand[0] + q.front[1] * 0.6, stand[1], stand[2] - q.front[0] * 0.6], look, true)
    check(await until(p, label), `"${label}"가 뜬다`)
    await p.keyboard.press('e')
    await p.waitForTimeout(1800)
    const at = await p.evaluate(() => [...window.__kmou.camera.position.toArray(), window.__kmou.controls.walking])
    const d = Math.hypot(at[0] - q.x, at[2] - q.z)
    check(d > 1 && Math.abs(at[1] - (q.floor + EYE)) < 0.1 && at[3], `그 앞에 마주 선다: 거리 ${d.toFixed(2)}m, 눈높이 ${at[1].toFixed(2)}, 걷는 중 ${at[3]}`)
    // 판의 네 귀가 화면의 어디에 오는지, 글자와 단추가 그 위를 덮는지(테의 폭 12화소까지는 봐준다)
    const seen = await p.evaluate(
      ([b, w, h]) => {
        const c = window.__kmou.camera
        const V = c.position.constructor
        const pts = [-1, 1].flatMap((s) =>
          [-1, 1].map((t) => new V(b.x - (b.front[1] * s * w) / 2, b.y + (t * h) / 2, b.z + (b.front[0] * s * w) / 2).project(c)),
        )
        const xs = pts.map((v) => ((v.x + 1) / 2) * innerWidth)
        const ys = pts.map((v) => ((1 - v.y) / 2) * innerHeight)
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round)
        const over = ['.find', '.round', '.bottom', '.prompt', '.place'].filter((s) =>
          [...document.querySelectorAll(s)].some((el) => {
            const r = el.getBoundingClientRect()
            return !el.hidden && r.width && r.left < box[2] - 12 && r.right > box[0] + 12 && r.top < box[3] - 12 && r.bottom > box[1] + 12
          }),
        )
        return { box, over }
      },
      [q, w, h],
    )
    check(seen.over.length === 0, `판이 글자와 단추에 가리지 않는다: 화면의 ${seen.box.join(', ')} ${seen.over.join(' ')}`)
    await p.screenshot({ path: join(out, `in_sign_${proto}.png`) })
    await p.keyboard.down('s')
    await p.waitForTimeout(500)
    await p.keyboard.up('s')
    await p.waitForTimeout(300)
    const y = await p.evaluate(() => window.__kmou.camera.position.y)
    check(Math.abs(y - (q.floor + EYE)) < 0.1, `다시 걸으면 같은 층에 서 있다: 눈높이 ${y.toFixed(2)}`)
  }
  // 복도가 없는 건물(도서관 본동)도 층마다 계단 문 옆에 안내판이 있다
  const bare = [0, 1, 2, 3].filter((k) => placed('B3', k, 'directory').length === 0)
  check(bare.length === 0, `도서관 본동의 네 층에 안내판이 있다(없는 층 ${bare.length}개)`)
  // 문 하나의 옆벽을 본다: 번호판의 이름이 그 방에 들어갔을 때의 이름과 같아야 한다
  const h = head('B1', 2)
  const [ox, , oz] = h.origin
  const hall = new Set(h.rooms.filter((r) => r.kind === 'corridor').map((r) => r.id))
  const room = h.rooms.find((r) => r.kind === 'lecture')
  const door = h.doors.find((d) => (d.a === room.id && hall.has(d.b)) || (d.b === room.id && hall.has(d.a)))
  const along = [Math.cos(door.yaw), -Math.sin(door.yaw)]
  const c = room.poly.reduce((s, q) => [s[0] + q[0] / room.poly.length, s[1] + q[1] / room.poly.length], [0, 0])
  let side = [-along[1], along[0]]
  if ((c[0] - door.p[0]) * side[0] + (c[1] - door.p[2]) * side[1] > 0) side = side.map((v) => -v)
  let note = ''
  for (const u of [door.w + 0.32, -0.32]) {
    const at = [door.p[0] + along[0] * u, door.p[2] + along[1] * u]
    await go(p, [ox + at[0] + side[0] * 1.2, h.y + EYE, oz + at[1] + side[1] * 1.2], [ox + at[0], h.y + 1.55, oz + at[1]], true)
    note = (await asks(p)).note
    if (note) break
  }
  await p.screenshot({ path: join(out, 'in_sign_plate.png') })
  await go(p, [ox + c[0], h.y + EYE, oz + c[1]], [ox + c[0] + 1, h.y + EYE, oz + c[1]], true)
  const place = (await asks(p)).place
  check(/^3\d\d호 강의실/.test(note) && place.includes(note.split(' · ')[0]), `번호판 "${note}"와 방 안의 이름 "${place}"가 같다`)
  const [clock] = placed('B1', 2, 'clock')
  await go(p, ...facing(clock, 2, clock.y), true)
  const now = new Date(Date.now() + 9 * 3600e3)
  const said = (await asks(p)).note.match(/(\d+)시 (\d+)분/)
  const minutes = said ? (Number(said[1]) % 12) * 60 + Number(said[2]) : -1
  const real = (now.getUTCHours() % 12) * 60 + now.getUTCMinutes()
  check(Math.abs(minutes - real) <= 1, `시계가 한국의 지금 시각을 가리킨다: ${said?.[0]}`)
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('panel')) {
  console.log('건물 정보 창')
  const { p, errors } = await open(arg('--q', 'quality=low'))
  const h = head('B1', 0)
  const top = [h.origin[0] - 20, h.y + 12, h.origin[2] + 12]
  await go(p, [h.origin[0] - 120, h.y + 90, h.origin[2] - 60], top)
  await p.evaluate(() => (document.querySelector('.labels').style.display = 'none'))
  // 처음 누르면 마우스만으로 둘러보기가 시작되고, 그다음부터 가운데 점의 건물을 누른다
  await p.mouse.click(640, 400)
  await p.waitForTimeout(700)
  await p.mouse.click(640, 400)
  await p.waitForSelector('.card:not([hidden]) .floors button', { timeout: 8000 }).catch(() => {})
  const card = await p.evaluate(() => ({
    text: document.querySelector('.card:not([hidden])')?.innerText ?? '',
    rows: document.querySelectorAll('.card .floors button').length,
  }))
  check(/B1/.test(card.text) && /공학1관/.test(card.text), `건물을 누르면 정보 창이 열린다: ${card.text.split('\n').slice(0, 3).join(' / ')}`)
  check(/지상 6층/.test(card.text) && !/추정|실제와/.test(card.text), '층수가 있고 면책 문구가 없다')
  check(card.rows === 6, `층마다 한 줄씩 ${card.rows}줄`)
  await p.screenshot({ path: join(out, 'in_panel.png') })
  await p.evaluate(() => [...document.querySelectorAll('.card .floors button')].find((b) => b.textContent.startsWith('4층'))?.click())
  const y = head('B1', 3).y + EYE
  await p.waitForFunction((v) => Math.abs(window.__kmou.camera.position.y - v) < 0.1, y, { timeout: 20000 }).catch(() => {})
  // 바쁜 컴퓨터에서는 옮겨 간 뒤 방을 알아보는 데 1초가 넘게 걸린다
  let got = await asks(p)
  for (let i = 0; i < 20 && !got.place; i++) {
    await p.waitForTimeout(400)
    got = await asks(p)
  }
  check(/공학1관 4층/.test(got.place), `고른 층에 들어선다: "${got.place}"`)
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)

  // 층 파일을 받지 못할 때: 몇 번 받아 보고 그만두고, 그사이 다른 층을 고르면 나중에 끌고 가지 않는다
  let asked = 0
  let shut = true
  await p.context().route('**/int_B1_5.bin*', (r) => {
    asked++
    return shut ? r.abort() : r.continue()
  })
  const facts = (i) =>
    p.evaluate(
      (n) =>
        window.__kmou.features
          .find((f) => f.about)
          .about('B1')
          .then((f) => f.levels[n].go()),
      i,
    )
  await go(p, [h.origin[0] - 120, h.y + 90, h.origin[2] - 60], top)
  asked = 0
  await facts(5)
  await p.waitForTimeout(6000)
  const [tries, said] = [asked, (await asks(p)).note]
  check(tries >= 1 && tries <= 5 && /받지 못했습니다/.test(said), `막힌 층은 6초 동안 ${tries}번만 받아 보고 알린다: "${said}"`)
  await facts(5)
  await p.waitForTimeout(100)
  await facts(1)
  await p.waitForFunction((v) => Math.abs(window.__kmou.camera.position.y - v) < 0.1, head('B1', 1).y + EYE, { timeout: 20000 }).catch(() => {})
  shut = false
  await p.waitForTimeout(6000)
  const stay = (await asks(p)).place
  check(/공학1관 2층/.test(stay), `그사이 고른 2층에 그대로 있다: "${stay}"`)
  errors.length = 0

  // 산 너머: 남동쪽 바다에서 절벽을 누르면 그 뒤의 건물 창이 열리지 않는다
  await p.evaluate(() => (document.querySelector('.card').hidden = true))
  await go(p, [500, 40, 0], [250, 22, 0])
  const behind = await p.evaluate(async () => {
    const k = window.__kmou
    const f = k.features.find((q) => q.pick)
    const got = []
    for (const y of [300, 400, 500]) for (const x of [440, 540, 640, 740, 840]) got.push(await f.pick(k.camera.position.clone(), k.controls.ray(x, y)))
    return got.filter(Boolean)
  })
  await p.screenshot({ path: join(out, 'in_panel_cliff.png') })
  await p.mouse.click(640, 400)
  await p.waitForTimeout(1500)
  check(
    await p.evaluate(() => document.querySelector('.card').hidden),
    `절벽을 누르면 창이 열리지 않는다(가운데 둘레 열다섯 곳에서 뽑힌 건물 ${behind.join(' ') || '없음'})`,
  )
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('ship')) {
  console.log('실습선: 현문에서 선교까지')
  const { p, errors } = await open(arg('--q', 'quality=low'))
  const sh = head2('ships')
  /** 점들을 차례로 걷는다. 한 점에 닿을 때마다 층을 받을 틈을 준다 */
  const walk = async (points) => {
    let at = null
    for (const t of points) {
      at = await p.evaluate(([x, z]) => {
        const k = window.__kmou
        const V = k.camera.position.constructor
        let q = k.camera.position.clone()
        for (let i = 0; i < 700; i++) {
          const d = Math.hypot(x - q.x, z - q.z)
          if (d < 0.12) break
          const s = Math.min(0.1, d)
          q = k.controls.walk(q, new V(q.x + ((x - q.x) / d) * s, q.y, q.z + ((z - q.z) / d) * s))
        }
        k.camera.position.copy(q)
        return [q.x, q.y, q.z, Math.hypot(x - q.x, z - q.z)]
      }, t)
      await p.waitForTimeout(350)
      await p.waitForFunction(() => window.__kmou.ready || window.__kmou.features.every((f) => !f.busy?.()), null, { timeout: 20000, polling: 100 })
    }
    return at
  }
  for (const [key, ship] of [
    ['B6', sh.ships[0]],
    ['B5', sh.ships[1]],
  ]) {
    const world = (q) => [sh.origin[0] + q[0], sh.origin[2] + q[1]]
    const [foot, end] = [world(ship.gang.a), world(ship.gang.b)]
    const deck = head(key, 0)
    const [ox, , oz] = deck.origin
    // 긴 통로의 두 끝. 현문에 가까운 끝이 이물 쪽 문이다
    const hall = deck.rooms.find((r) => r.kind === 'corridor').poly
    const mid = (a, b) => [ox + (a[0] + b[0]) / 2, oz + (a[1] + b[1]) / 2]
    const ends =
      Math.hypot(hall[0][0] - hall[1][0], hall[0][1] - hall[1][1]) < 3
        ? [mid(hall[0], hall[1]), mid(hall[2], hall[3])]
        : [mid(hall[1], hall[2]), mid(hall[3], hall[0])]
    ends.sort((a, b) => Math.hypot(a[0] - end[0], a[1] - end[1]) - Math.hypot(b[0] - end[0], b[1] - end[1]))
    const [bow, stern] = ends
    const L = Math.hypot(stern[0] - bow[0], stern[1] - bow[1])
    const on = (t) => [bow[0] + ((stern[0] - bow[0]) * t) / L, bow[1] + ((stern[1] - bow[1]) * t) / L]
    const dir = [end[0] - foot[0], end[1] - foot[1]]
    // 현문에 오르면 배 안쪽으로 한 걸음 들어서고, 회랑(집과 옆면 판 사이)을 따라 거주구의 이물 쪽 끝을 지난다
    const t0 = ((end[0] - bow[0]) * (stern[0] - bow[0]) + (end[1] - bow[1]) * (stern[1] - bow[1])) / L
    const far = Math.hypot(on(t0)[0] - end[0], on(t0)[1] - end[1])
    const aside = [t0, -2.6].map((t) => [0, 1].map((i) => on(t)[i] + ((end[i] - on(t0)[i]) * (far - 0.8)) / far))
    await go(p, [foot[0], (await p.evaluate(([x, z]) => window.__kmou.ground.at(x, z), foot)) + EYE, foot[1]], [end[0], 6, end[1]], true)
    await walk([[foot[0] + dir[0] * 0.5, foot[1] + dir[1] * 0.5], ...aside, on(-2.6), on(-1.2)])
    const inside = await walk([on(1.5)])
    check(
      Math.abs(inside[1] - (deck.y + EYE)) < 0.1 && inside[3] < 0.2,
      `${ship.name}: 현문에서 갑판을 지나 거주구의 문으로 들어선다: 눈높이 ${inside[1].toFixed(2)}`,
    )
    let at = inside
    const top = JSON.parse(readFileSync(join(root, 'public/data/campus/interior.json'), 'utf8')).buildings.find((b) => b.key === key).levels.length - 1
    for (let k = 0; k < top; k++) {
      const h = head(key, k)
      const [r1, r2] = h.ramps
      const c = (r) => [0, 1].map((i) => r.poly.reduce((s, q) => s + q[i] / 4, 0))
      const along = (r, t) => {
        const m = c(r)
        return [ox + m[0] + (r.b[0] - r.a[0]) * (t - 0.5), oz + m[1] + (r.b[1] - r.a[1]) * (t - 0.5)]
      }
      const lobby = h.rooms.filter((r) => r.kind === 'corridor')[1].poly
      const l = [ox + lobby.reduce((s, q) => s + q[0] / 4, 0), oz + lobby.reduce((s, q) => s + q[1] / 4, 0)]
      const door = h.doors.find((d) => h.rooms.find((r) => r.id === d.a)?.kind === 'stair' || h.rooms.find((r) => r.id === d.b)?.kind === 'stair')
      const gate = [ox + door.p[0] + (Math.cos(door.yaw) * door.w) / 2, oz + door.p[2] - (Math.sin(door.yaw) * door.w) / 2]
      const beside = (() => {
        // 통로에서 가로 통로로 꺾는 자리
        const t = ((l[0] - bow[0]) * (stern[0] - bow[0]) + (l[1] - bow[1]) * (stern[1] - bow[1])) / L
        return on(t)
      })()
      at = await walk([
        ...(k ? [] : [beside]),
        l,
        gate,
        along(r1, -0.12),
        along(r1, 1.15),
        along(r2, -0.15),
        along(r2, 1.12),
        gate,
        ...(k < top - 1 ? [l] : []),
      ])
    }
    const bridge = head(key, top)
    check(
      Math.abs(at[1] - (bridge.y + EYE)) < 0.1,
      `${ship.name}: 계단 ${top}층을 걸어 선교에 닿는다: 눈높이 ${at[1].toFixed(2)} (선교 ${(bridge.y + EYE).toFixed(2)})`,
    )
    const helm = placed(key, top, 'helm')[0]
    await go(p, ...facing(helm, 1.2, helm.floor + 1.15), true)
    check(await until(p, '타륜 돌리기'), `조타대 앞에서 "타륜 돌리기"가 뜬다("${(await asks(p)).place}")`)
    await p.screenshot({ path: join(out, `in_ship_${key}.png`) })
    // 조종대를 뚫고 창 쪽으로 나가지 못한다
    const through = await walk([[helm.x - helm.front[0] * 2.5, helm.z - helm.front[1] * 2.5]])
    check(through[3] > 1.5, `조종대에 막힌다: 남은 거리 ${through[3].toFixed(2)}m`)
  }
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('phone')) {
  console.log('휴대폰 크기에서 겹침')
  const { p, errors } = await open('quality=low', { width: 375, height: 812 }, { hasTouch: true, isMobile: true })
  const g = head('B1', 0)
  const e = g.elevators[0]
  const front = [g.origin[0] + e.p[0] + e.n[0] * 0.9, g.y + EYE, g.origin[2] + e.p[2] + e.n[1] * 0.9]
  await go(p, front, [front[0] - e.n[0] * 4, front[1], front[2] - e.n[1] * 4], true)
  await p.waitForTimeout(900)
  await p.evaluate(() => document.querySelector('.prompt .primary')?.click())
  await p.waitForTimeout(300)
  const boxes = await p.evaluate(() => {
    const r = (s) => {
      const el = document.querySelector(s)
      if (!el || el.hidden) return null
      const b = el.getBoundingClientRect()
      return b.width ? [b.left, b.top, b.right, b.bottom].map(Math.round) : null
    }
    return { stick: r('.stick'), bottom: r('.bottom'), prompt: r('.prompt'), place: r('.place'), top: r('.top'), w: innerWidth, h: innerHeight }
  })
  const hit = (a, b) => a && b && a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
  const inside = (a) => !a || (a[0] >= 0 && a[2] <= boxes.w && a[1] >= 0 && a[3] <= boxes.h)
  check(!!boxes.prompt && !!boxes.place, `할 일 단추와 있는 곳이 뜬다 ${JSON.stringify(boxes)}`)
  check(!hit(boxes.prompt, boxes.stick) && !hit(boxes.prompt, boxes.bottom), '할 일 단추가 조이스틱, 아래 막대와 겹치지 않는다')
  check(!hit(boxes.place, boxes.top), '있는 곳이 찾기 칸과 겹치지 않는다')
  check(inside(boxes.prompt) && inside(boxes.place), '화면 밖으로 나가지 않는다')
  await p.screenshot({ path: join(out, 'in_phone.png') })
  // 건물 정보 창: 찾기로 열어 화면 안에 다 들어오고 조이스틱을 가리지 않는지
  await p.fill('.find input', 'B1')
  await p.evaluate(() => document.querySelector('.results button')?.click())
  await p.waitForSelector('.card:not([hidden]) .floors button', { timeout: 8000 }).catch(() => {})
  await p.waitForTimeout(400)
  const card = await p.evaluate(() => {
    const b = document.querySelector('.card').getBoundingClientRect()
    const row = document.querySelector('.card .floors button')?.getBoundingClientRect()
    return { box: [b.left, b.top, b.right, b.bottom].map(Math.round), row: row ? Math.round(row.height) : 0 }
  })
  await p.screenshot({ path: join(out, 'in_phone_card.png') })
  check(inside(card.box) && !hit(card.box, boxes.stick) && card.row >= 44, `정보 창이 화면 안에 있고 조이스틱과 겹치지 않는다 ${JSON.stringify(card)}`)
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 2).join(' | ')}`)
  await p.close()
}

if (only.includes('webgl')) {
  console.log('WebGPU 없이 방 안')
  const { p, errors } = await open('freeze&webgl&quality=low')
  const v = viewOf('B1', 2, 'lecture')
  await go(p, v.eye, v.at)
  const info = await p.evaluate(() => ({ webgpu: window.__kmou.webgpu, preset: window.__kmou.preset, triangles: window.__kmou.info.triangles }))
  await p.screenshot({ path: join(out, 'in_webgl.png') })
  check(info.webgpu === false && info.triangles > 50000, `WebGL2로 그린다 ${JSON.stringify(info)}`)
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 3).join(' | ')}`)
  await p.close()
}

await browser.close()
free()
console.log(fails.length ? `실패 ${fails.length}개` : '모두 통과')
process.exit(fails.length ? 1 : 0)
