// 느린 통신에서 여는 시간. 묶은 앱(vite build)과 자료를 정한 속도와 지연으로 내주는 작은 서버를 띄우고 첫 화면까지를 잰다.
// 크롬의 통신 흉내는 워커의 요청에 걸리지 않아 서버 쪽에서 늦춘다. 여러 요청이 속도를 나눠 쓴다.
// 실행: node slow.mjs [--mbps 20] [--rtt 60] [--mobile --size 390x844 --dpr 3] [--q "tier=3"] [--nobuild] [--shots 이름]
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'
import { arg, collect, launch, ROOT, SHOTS, sleep, takeSlot, tally, WEB } from './lib.mjs'

// --root: 다른 작업 공간의 앱을 잰다(고치기 전과 견줄 때). 그쪽 폴더에는 아무것도 쓰지 않는다
const root = arg('--root', WEB)
const dist = join(ROOT, 'data/work/web/v2/device2', root === WEB ? 'dist' : 'dist_before')
if (!process.argv.includes('--nobuild') || !existsSync(join(dist, 'index.html')))
  // 자료 폴더(800MB)는 옮기지 않는다. 아래의 서버가 제자리에서 내준다
  await build({ root, logLevel: 'warn', build: { outDir: dist, emptyOutDir: true, copyPublicDir: false } })

const RATE = (Number(arg('--mbps', 20)) * 1e6) / 8
const RTT = Number(arg('--rtt', 60))
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}
const PIECE = 16384
let free = 0
let sent = 0
/** 모든 응답이 한 줄로 지나가는 길. 조각이 다 나갈 시각까지 기다린다 */
const pass = async (n) => {
  const now = performance.now()
  free = Math.max(free, now) + (n / RATE) * 1000
  sent += n
  await sleep(free - now)
}
/** 요청이 온 때와 다 나간 때. --trace로 적는다 */
const trace = []
const server = createServer(async (req, res) => {
  const row = { path: req.url, from: performance.now(), to: 0 }
  trace.push(row)
  res.on('finish', () => (row.to = performance.now()))
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = path.startsWith('/data/') ? join(WEB, 'public', path) : join(dist, path === '/' ? 'index.html' : path)
  const at = existsSync(file) && statSync(file).isFile() ? file : join(WEB, 'public', path)
  await sleep(RTT)
  if (!existsSync(at) || !statSync(at).isFile()) return res.writeHead(404).end()
  const type = types[extname(at)] ?? 'application/octet-stream'
  if (/\.(js|css|html|json)$/.test(at)) {
    const body = gzipSync(readFileSync(at))
    res.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip', 'content-length': body.length })
    for (let o = 0; o < body.length; o += PIECE) {
      await pass(Math.min(PIECE, body.length - o))
      res.write(body.subarray(o, o + PIECE))
    }
    return res.end()
  }
  res.writeHead(200, { 'content-type': type, 'content-length': statSync(at).size })
  for await (const c of createReadStream(at, { highWaterMark: PIECE })) {
    await pass(c.length)
    if (!res.write(c)) await new Promise((r) => (res.once('drain', r), res.once('close', r)))
    if (res.destroyed) return
  }
  res.end()
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))

const [width, height] = arg('--size', '1512x860').split('x').map(Number)
const mobile = process.argv.includes('--mobile')
const done = await takeSlot()
const b = await launch()
const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 2)), isMobile: mobile, hasTouch: mobile })
const p = await ctx.newPage()
const log = collect(p)
const shots = arg('--shots', '')
const t0 = performance.now()
const at = {}
const mark = (k) => (at[k] = { sec: Math.round((performance.now() - t0) / 100) / 10, MB: Math.round(sent / 1e4) / 100 })
const q = arg('--q', '')
void p.goto(`http://127.0.0.1:${server.address().port}/${q ? '?' + q : ''}`)
const wait = (f) => p.waitForFunction(f, null, { timeout: 240000, polling: 50 })
await wait(() => document.querySelector('.ui'))
mark('안내 화면')
await wait(() => window.__busan)
mark('도시 준비')
await wait(() => window.__busan.opened)
mark('열림')
if (shots) await p.screenshot({ path: join(SHOTS, `${shots}_open.png`) })
await wait(() => window.__busan.ready)
mark('다 받음')
if (shots) await p.screenshot({ path: join(SHOTS, `${shots}_ready.png`) })
console.log(JSON.stringify({ mbps: RATE * 8e-6, rtt: RTT, size: `${width}x${height}`, mobile, q, at, tier: await p.evaluate(() => window.__busan.tier.tier) }))
if (process.argv.includes('--trace'))
  for (const r of trace.filter((r) => r.from - t0 < at['열림'].sec * 1000))
    console.log(`  ${((r.from - t0) / 1000).toFixed(2)} → ${((r.to - t0) / 1000).toFixed(2)}  ${r.path.slice(0, 90)}`)
tally(log)
  .slice(0, 6)
  .forEach((l) => console.log('   !', l))
await b.close()
done()
server.closeAllConnections()
server.close()
