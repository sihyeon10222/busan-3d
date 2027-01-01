// 투어를 도는 동안 길게 멈춘 프레임이 무엇을 하느라 멈췄는지 적는다. GPU에 만든 그림·버퍼·파이프라인과 올린 바이트를 프레임마다 센다.
// 기계가 붐비면 시간은 믿을 수 없다. "한 프레임에 얼마를 올렸나"를 본다.
// 실행: node jank.mjs [--sec 90] [--size 1512x860] [--dpr 2] [--q "..."] [--over 50] [--turn]   (--turn: 투어 대신 제자리에서 한 바퀴 돈다)
import { arg, collect, launch, takeSlot, tally, URL0, waitOpened } from './lib.mjs'

const WATCH = `(() => {
  if (!window.GPUDevice) return
  const c = (window.__count = { tex: 0, texMB: 0, buf: 0, bufMB: 0, writeMB: 0, sync: 0, async: 0, names: [] })
  const wrap = (o, k, f) => { const g = o[k]; o[k] = function (...a) { f(...a); return g.apply(this, a) } }
  const D = GPUDevice.prototype, Q = GPUQueue.prototype
  wrap(D, 'createTexture', () => c.tex++)
  wrap(D, 'createBuffer', (d) => { c.buf++; c.bufMB += d.size / 1e6 })
  wrap(D, 'createRenderPipeline', (d) => { c.sync++; c.names.push(d.label || '?') })
  wrap(D, 'createRenderPipelineAsync', () => c.async++)
  wrap(Q, 'writeTexture', (d, data, l, z) => { c.texMB += ((l.bytesPerRow ?? 0) * (l.rowsPerImage ?? z.height ?? z[1] ?? 1) * (z.depthOrArrayLayers ?? z[2] ?? 1)) / 1e6 })
  wrap(Q, 'writeBuffer', (b, o, data) => { c.writeMB += (data.byteLength ?? 0) / 1e6 })
  const rows = (window.__rows = [])
  let last = performance.now(), prev = { ...c }
  const tick = () => {
    const now = performance.now()
    const d = {}
    for (const k of ['tex', 'texMB', 'buf', 'bufMB', 'writeMB', 'sync', 'async']) d[k] = Math.round((c[k] - prev[k]) * 10) / 10
    const b = window.__busan
    if (b?.opened) rows.push({ t: Math.round(now), ms: Math.round(now - last), ...d, names: c.names.slice(), tiles: b.streamer.stats().inflight, cpu: b.info?.cpu })
    c.names = []
    prev = { ...c }
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()`

const [width, height] = arg('--size', '1512x860').split('x').map(Number)
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 2)) })
const log = collect(p)
await p.addInitScript(WATCH)
const q = arg('--q', '')
await p.goto(`${URL0}${q ? '?' + q : ''}`)
await waitOpened(p)
await p.waitForTimeout(8000)
await p.evaluate(() => (window.__rows.length = 0))
const sec = Number(arg('--sec', 90))
// --profile: 긴 프레임 안에서 주 스레드가 쓴 시간을 함수별로 모은다
const cdp = process.argv.includes('--profile') ? await p.context().newCDPSession(p) : null
if (cdp) {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 })
  await cdp.send('Profiler.start')
  await p.evaluate(() => console.timeStamp?.('go'))
}
const zero = cdp ? await p.evaluate(() => performance.now()) : 0
if (process.argv.includes('--turn')) {
  await p.evaluate((sec) => {
    const c = window.__busan.controls
    window.__busan.director.release()
    const t0 = performance.now()
    const from = c.yaw
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / (sec * 1000))
      c.yaw = from + k * Math.PI * 2
      if (k < 1) requestAnimationFrame(step)
    }
    step()
  }, sec)
} else {
  await p.mouse.move(600, 300)
  await p.getByRole('button', { name: '자동 비행', exact: true }).click()
}
await p.waitForTimeout(sec * 1000)
const rows = await p.evaluate(() => window.__rows)
if (cdp) {
  const { profile } = await cdp.send('Profiler.stop')
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
  const up = new Map()
  for (const n of profile.nodes) for (const k of n.children ?? []) up.set(k, n.id)
  const long = rows.filter((r) => r.ms > Number(arg('--over', 50))).map((r) => [r.t - r.ms, r.t])
  const self = new Map()
  const whole = new Map()
  const name = (n) => `${n.callFrame.functionName || '(이름 없음)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`
  let t = 0
  profile.samples.forEach((id, i) => {
    t += profile.timeDeltas[i] / 1000
    const at = zero + t
    if (!long.some(([a, b]) => at >= a && at <= b)) return
    const d = (profile.timeDeltas[i + 1] ?? 0) / 1000
    const n = nodes.get(id)
    self.set(name(n), (self.get(name(n)) ?? 0) + d)
    const seen = new Set()
    for (let k = id; k !== undefined; k = up.get(k)) {
      const q = name(nodes.get(k))
      if (!seen.has(q)) whole.set(q, (whole.get(q) ?? 0) + d)
      seen.add(q)
    }
  })
  const show = (m, n) =>
    [...m]
      .sort((x, y) => y[1] - x[1])
      .slice(0, n)
      .map(([k, v]) => `    ${v.toFixed(0)}ms ${k}`)
      .join('\n')
  console.log(`긴 프레임 ${long.length}개\n  스스로 쓴 시간\n${show(self, 22)}\n  부른 것까지\n${show(whole, 45)}`)
}
const over = Number(arg('--over', 50))
const sorted = rows.map((r) => r.ms).sort((x, y) => x - y)
const sum = (k) => Math.round(rows.reduce((s, r) => s + r[k], 0) * 10) / 10
console.log(
  JSON.stringify({
    q,
    frames: rows.length,
    p50: sorted[sorted.length >> 1],
    p99: sorted[Math.floor(sorted.length * 0.99)],
    max: sorted.at(-1),
    over50: rows.filter((r) => r.ms > 50).length,
    over100: rows.filter((r) => r.ms > 100).length,
    bufMB: sum('bufMB'),
    texMB: sum('texMB'),
    heaviestUploadMB: Math.max(...rows.map((r) => r.bufMB + r.texMB)),
    uploads10MB: rows.filter((r) => r.bufMB + r.texMB > 10).length,
    sync: sum('sync'),
    touring: await p.evaluate(() => window.__busan.director.mode),
  }),
)
for (const r of rows
  .filter((r, i) => r.ms > over || r.bufMB + r.texMB > 10 || rows[i + 1]?.ms > over)
  .sort((x, y) => y.ms - x.ms)
  .slice(0, 30))
  console.log(
    `  ${r.ms}ms @${r.t} tex${r.tex}/${r.texMB}MB buf${r.buf}/${r.bufMB}MB write${r.writeMB} sync${r.sync} async${r.async} 받는 타일${r.tiles} ${r.names.join(',').slice(0, 120)}`,
  )
tally(log)
  .slice(0, 6)
  .forEach((l) => console.log('   !', l))
await b.close()
free()
