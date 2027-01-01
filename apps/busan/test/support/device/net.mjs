// 처음 열 때 받는 양과 첫 화면까지의 시간. 캐시 없는 새 창, 주소에 아무것도 붙이지 않는다.
// 실행: node net.mjs [--size 1512x860] [--dpr 2] [--mobile] [--q "webgl"] [--tag 이름]
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, collect, launch, takeSlot, tally, URL0, WEB, WORK } from './lib.mjs'

const [width, height] = arg('--size', '1512x860').split('x').map(Number)
const mobile = process.argv.includes('--mobile')
const q = arg('--q', '')
const free = await takeSlot()
const b = await launch()
const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 2)), isMobile: mobile, hasTouch: mobile })
// 열리는 순간에 시작하는 요청(본래 크기로 바꿔 끼우기, 미뤄 둔 그림)은 로컬 디스크에서 몇 ms 만에 끝나, 끝난 시각으로 가르면
// 실행마다 "열리기 전"에 들었다 빠졌다 한다. 페이지 안에서 요청을 보낸 시각과 열린 시각을 같은 시계로 적어 가른다
await ctx.addInitScript(() => {
  const sent = (window.__sent = [])
  const post = Worker.prototype.postMessage
  Worker.prototype.postMessage = function (m, ...rest) {
    if (m && typeof m.url === 'string') sent.push([m.url, performance.now()])
    return post.call(this, m, ...rest)
  }
  const get = window.fetch
  window.fetch = function (u, ...rest) {
    sent.push([String(u?.url ?? u), performance.now()])
    return get.call(this, u, ...rest)
  }
  const add = DOMTokenList.prototype.add
  DOMTokenList.prototype.add = function (...names) {
    if (names.includes('ui--open')) window.__openedAt ??= performance.now()
    return add.apply(this, names)
  }
})
const p = await ctx.newPage()
const log = collect(p)
const reqs = []
const t0 = Date.now()
p.on('requestfinished', (r) => reqs.push({ url: r.url(), t: Date.now() - t0 }))
p.on('requestfailed', (r) => reqs.push({ url: r.url(), t: Date.now() - t0, failed: true }))
await p.goto(`${URL0}${q ? '?' + q : ''}`)
const marks = {}
marks.gotoMs = Date.now() - t0
await p.waitForFunction(() => window.__busan, null, { timeout: 60000, polling: 50 })
marks.rendererMs = Date.now() - t0
await p.waitForFunction(() => window.__busan.frames > 0, null, { timeout: 60000, polling: 50 })
marks.firstFrameMs = Date.now() - t0
await p.waitForFunction(() => window.__busan.opened, null, { timeout: 90000, polling: 50 })
marks.openedMs = Date.now() - t0
await p.waitForTimeout(12000)
marks.endMs = Date.now() - t0
const size = (u) => {
  const path = decodeURIComponent(new URL(u).pathname)
  if (!path.startsWith('/data/')) return null
  const f = join(WEB, 'public', path)
  return existsSync(f) ? statSync(f).size : 0
}
const folder = (u) => {
  const path = new URL(u).pathname
  if (!path.startsWith('/data/')) return path.startsWith('/src/') || path.startsWith('/node_modules/') || path.startsWith('/@') ? '(코드: 개발 서버)' : '(기타)'
  const parts = path.split('/')
  return parts.length > 3 ? parts[2] + (parts[2] === 'zones' && parts.length > 4 ? '/' + parts[3] : '') : '(data 루트)'
}
const sum = (list) => {
  const by = {}
  let total = 0
  let n = 0
  for (const r of list) {
    const s = size(r.url)
    if (s === null) continue
    const k = folder(r.url)
    by[k] = by[k] ?? { n: 0, MB: 0 }
    by[k].n++
    by[k].MB += s / 1e6
    total += s
    n++
  }
  for (const k in by) by[k].MB = Math.round(by[k].MB * 100) / 100
  return { files: n, MB: Math.round(total / 1e4) / 100, by }
}
const page = await p.evaluate(() => ({ sent: window.__sent, openedAt: window.__openedAt }))
/** 화면이 열리기 전에 보낸 요청의 주소 */
const before = new Set(page.sent.filter(([, t]) => t < page.openedAt).map(([u]) => new URL(u, URL0).href))
const out = {
  size: `${width}x${height}`,
  mobile,
  q,
  marks,
  // 열리기 전에 보낸 요청 전부(열린 뒤에 끝난 것도 센다)
  // 같은 파일을 열린 뒤에 다시 부르는 것(압축된 채로 쥐는 먼 타일. 실제로는 캐시에서 온다)은 한 번만 센다
  untilOpened: sum(reqs.filter((r, i) => before.has(r.url) && reqs.findIndex((q) => q.url === r.url) === i)),
  // 열린 것을 알아챈 때(50ms마다 물음)까지 끝난 요청. 예전 기록과 견주는 값이다
  finishedByOpen: sum(reqs.filter((r) => r.t <= marks.openedMs)),
  untilEnd: sum(reqs),
  dataSeen: reqs.filter((r) => size(r.url) !== null).length,
  tilesSeen: reqs.filter((r) => /\/data\/tiles\//.test(r.url)).length,
  groundSeen: reqs.filter((r) => /\/data\/ground\//.test(r.url)).length,
  codeRequests: reqs.filter((r) => size(r.url) === null).length,
  largest: reqs
    .map((r) => ({ u: new URL(r.url).pathname, MB: (size(r.url) ?? 0) / 1e6, t: r.t }))
    .sort((a, b) => b.MB - a.MB)
    .slice(0, 12)
    .map((r) => `${r.MB.toFixed(2)}MB ${r.u} @${r.t}ms`),
  level: await p.evaluate(() => window.__busan.governor.level),
  log: tally(log).slice(0, 6),
}
writeFileSync(
  join(WORK, `net_${arg('--tag', '')}${mobile ? 'mobile' : 'desktop'}${q ? '_' + q.replace(/\W+/g, '_') : ''}.json`),
  JSON.stringify({ ...out, reqs }, null, 1),
)
console.log(JSON.stringify(out, null, 1))
await b.close()
free()
