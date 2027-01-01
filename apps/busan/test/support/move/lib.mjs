// 이동과 걷기를 재는 도구의 공통 조각. 기록은 data/work/web/v2/move/<BUSAN_RUN>/, 화면 이름은 move_로 시작한다.
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { chromium } from 'playwright-core'
import { takeSlot } from '../slot.mjs'

export { takeSlot }
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
export const ROOT = resolve(WEB, '..')
export const SHOTS = join(ROOT, 'data/work/web/shots')
export const WORK = join(ROOT, 'data/work/web/v2', process.env.BUSAN_LANE ?? 'move', process.env.BUSAN_RUN ?? 'run')
const PORT = Number(process.env.BUSAN_PORT ?? 5191)
export const URL0 = `http://127.0.0.1:${PORT}/`
/** 화면 이름의 앞부분. 고치기 전(base)과 뒤를 가른다 */
export const TAG = `${process.env.BUSAN_LANE ?? 'move'}_${process.env.BUSAN_RUN ? process.env.BUSAN_RUN + '_' : ''}`
mkdirSync(SHOTS, { recursive: true })
mkdirSync(WORK, { recursive: true })

export const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
export const flag = (k) => process.argv.includes(k)
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const launch = (extra = []) =>
  chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb', ...extra],
  })

export const collect = (page) => {
  const log = new Map()
  const put = (l) => log.set(l, (log.get(l) ?? 0) + 1)
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && put(`${m.type()}: ${m.text().slice(0, 400)}`))
  page.on('pageerror', (e) => put('pageerror: ' + String(e).slice(0, 600)))
  return () => [...log].slice(0, 8).forEach(([l, n]) => console.log(`   ! ${n}x ${l}`))
}

export const opened = (page, timeout = 240000) => page.waitForFunction(() => window.__busan?.opened && window.__busan?.ready, null, { timeout, polling: 200 })

/** GPU에 만든 버퍼와 그림의 바이트. 한 프레임에 얼마를 올렸는지 본다 */
export const WATCH = `(() => {
  const c = (window.__up = { mb: 0 })
  if (!window.GPUDevice) return
  const wrap = (o, k, f) => { const g = o[k]; o[k] = function (...a) { f(...a); return g.apply(this, a) } }
  wrap(GPUDevice.prototype, 'createBuffer', (d) => { c.mb += d.size / 1e6 })
  wrap(GPUQueue.prototype, 'writeTexture', (d, data, l, z) => { c.mb += ((l.bytesPerRow ?? 0) * (l.rowsPerImage ?? z.height ?? z[1] ?? 1) * (z.depthOrArrayLayers ?? z[2] ?? 1)) / 1e6 })
})()`

/**
 * 앱은 개발 서버에서, 자료(/data/)는 디스크에서 정한 속도로 내주는 서버. 크롬의 통신 흉내는 워커의 요청에 걸리지 않아 서버 쪽에서 늦춘다.
 * 여러 요청이 속도를 나눠 쓴다.
 */
export const slowServer = async (mbps, rtt = 60) => {
  const rate = (mbps * 1e6) / 8
  let free = 0
  const pass = async (n) => {
    const now = performance.now()
    free = Math.max(free, now) + (n / rate) * 1000
    await sleep(free - now)
  }
  /** 자료마다 요청이 온 때와 다 나간 때(performance.now), 크기 */
  const trace = []
  const types = { '.json': 'application/json', '.webp': 'image/webp' }
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (!path.startsWith('/data/')) {
      const r = request({ host: '127.0.0.1', port: PORT, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${PORT}` } }, (a) => {
        res.writeHead(a.statusCode, a.headers)
        a.pipe(res)
      })
      r.on('error', () => res.destroy())
      return req.pipe(r)
    }
    const at = join(WEB, 'public', path)
    const row = { path: path.slice(6), from: performance.now(), to: 0, size: 0 }
    trace.push(row)
    await sleep(rtt)
    if (!existsSync(at) || !statSync(at).isFile()) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': types[extname(at)] ?? 'application/octet-stream', 'content-length': statSync(at).size })
    for await (const c of createReadStream(at, { highWaterMark: 16384 })) {
      await pass(c.length)
      if (res.destroyed) return
      if (!res.write(c)) await new Promise((r) => (res.once('drain', r), res.once('close', r)))
    }
    Object.assign(row, { to: performance.now(), size: statSync(at).size })
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { trace, url: `http://127.0.0.1:${server.address().port}/`, close: () => (server.closeAllConnections(), server.close()) }
}
