// 정점 메모리를 누가 쥐고 있는지 나눠 센다. 장면의 물체 이름을 묶음으로 접어 GPU에 올라간 바이트와 CPU 배열의 바이트를 적는다.
// 실행: node mem-parts.mjs gw_b,seomyeon_S4 [--q "tier=3"] [--top 40] [--then 화각,화각]   (--then: 같은 페이지에서 옮겨 다니며 잰다)
import { arg, collect, launch, takeSlot, tally, URL0, waitReady } from './lib.mjs'
import { LEDGER } from './page-side.mjs'

const PARTS = `(() => {
  const b = window.__busan, backend = b.renderer.backend
  const seen = new Map()
  const named = (o) => {
    for (let p = o; p; p = p.parent) {
      if (/^x\\d+_y\\d+_[acd]$/.test(p.name)) {
        const m = Array.isArray(o.material) ? o.material[0] : o.material
        return 'tile_' + p.name.slice(-1) + ':' + (m?.name || o.name || '?')
      }
    }
    const top = []
    for (let p = o; p && p.parent; p = p.parent) if (p.name) top.unshift(p.name)
    return (top.join('/') || o.type).replace(/-?\\d+(_-?\\d+)*/g, '#') + (o.material?.name && !o.name ? ':' + o.material.name : '')
  }
  b.scene.traverse((o) => {
    const g = o.geometry
    if (!g) return
    const who = named(o)
    for (const [k, a0] of [...Object.entries(g.attributes), ['index', g.index]]) {
      if (!a0) continue
      const a = a0.isInterleavedBufferAttribute ? a0.data : a0
      if (seen.has(a)) continue
      const n = a.count * (a0.isInterleavedBufferAttribute ? a.stride : a.itemSize) * a.array.BYTES_PER_ELEMENT
      const up = backend.has(a) && !!(backend.get(a).buffer || backend.get(a).bufferGPU)
      seen.set(a, { who, k, n, cpu: a.array.byteLength, up, f32: a.array instanceof Float32Array, inst: !!a.isInstancedBufferAttribute })
    }
  })
  const by = new Map()
  for (const r of seen.values()) {
    const e = by.get(r.who) ?? by.set(r.who, { gpu: 0, cpu: 0, f32: 0, buffers: 0, keys: {} }).get(r.who)
    if (r.up) { e.gpu += r.n; e.keys[r.k] = (e.keys[r.k] ?? 0) + r.n / 1e6; if (r.f32) e.f32 += r.n }
    e.cpu += r.cpu; e.buffers++
  }
  const mb = (v) => Math.round(v / 1e4) / 100
  const list = [...by].map(([who, e]) => ({ who, gpu: mb(e.gpu), cpu: mb(e.cpu), f32: mb(e.f32), n: e.buffers, keys: Object.fromEntries(Object.entries(e.keys).filter(([, v]) => v > 1).map(([k, v]) => [k, Math.round(v * 10) / 10])) }))
  const m = b.renderer.info.memory
  return { total: mb(m.total ?? 0), tex: mb(m.texturesSize ?? 0), attr: mb((m.attributesSize ?? 0) + (m.indexAttributesSize ?? 0)), sum: mb([...by.values()].reduce((s, e) => s + e.gpu, 0)), tiles: b.streamer.stats(), list: list.sort((p, q) => q.gpu + q.cpu / 4 - p.gpu - p.cpu / 4), ledger: window.__ledger?.report(60) }
})()`

const views = process.argv[2].split(',')
const free = await takeSlot()
const b = await launch(['--js-flags=--expose-gc'])
const show = async (p, v) => {
  const r = await p.evaluate(PARTS)
  const { list, ledger, ...head } = r
  console.log(
    `== ${v} ${arg('--q', '')}`,
    JSON.stringify(head),
    ledger ? JSON.stringify({ tex: ledger.texMB, target: ledger.targetMB, buf: ledger.bufMB, by: ledger.bufBy }) : '',
  )
  for (const e of list.slice(0, Number(arg('--top', 40))))
    console.log(`  gpu ${e.gpu}  cpu ${e.cpu}  f32 ${e.f32}  n${e.n}  ${e.who}  ${JSON.stringify(e.keys)}`)
  if (process.argv.includes('--tex')) ledger?.top.forEach((l) => console.log('    ', l))
}
for (const v of views) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const log = collect(p)
  // --stacks: 그림마다 만든 자리를 함께 적는다
  if (process.argv.includes('--stacks')) await p.addInitScript('window.__stacks = true')
  await p.addInitScript(LEDGER)
  await p.goto(`${URL0}?view=${v}&freeze&dpr=1&${arg('--q', '')}`)
  await waitReady(p)
  await p.waitForTimeout(Number(arg('--settle', 16000)))
  await show(p, v)
  for (const t of arg('--then', '').split(',').filter(Boolean)) {
    await p.evaluate((t) => ((window.__busan.ready = false), window.__busan.go(t)), t)
    await p.waitForTimeout(1500)
    await waitReady(p)
    await p.waitForTimeout(Number(arg('--settle', 16000)))
    await show(p, `${v} → ${t}`)
  }
  tally(log)
    .slice(0, 6)
    .forEach((l) => console.log('   !', l))
  await p.close()
}
await b.close()
free()
