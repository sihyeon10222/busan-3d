// JS 힙에 남은 큰 배열을 누가 붙들고 있는지 찾는다. 실행: node test/support/heap.mjs [--view gw_b] [--q "..."]
import { chromium } from 'playwright-core'
import { takeSlot } from './slot.mjs'

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
await takeSlot()
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
await p.goto(`http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/?view=${arg('--view', 'gw_b')}&freeze&dpr=1&${arg('--q', '')}`)
await p.waitForFunction(() => window.__busan?.ready, null, { timeout: 60000, polling: 200 })
await p.waitForTimeout(3000)
const cdp = await p.context().newCDPSession(p)
const chunks = []
cdp.on('HeapProfiler.addHeapSnapshotChunk', (e) => chunks.push(e.chunk))
await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
const s = JSON.parse(chunks.join(''))
await b.close()
const { node_fields: nf, edge_fields: ef, node_types: nt, edge_types: et } = s.snapshot.meta
const N = nf.length
const E = ef.length
const f = Object.fromEntries(nf.map((k, i) => [k, i]))
const g = Object.fromEntries(ef.map((k, i) => [k, i]))
const count = s.nodes.length / N
const name = (i) => s.strings[s.nodes[i * N + f.name]]
const size = (i) => s.nodes[i * N + f.self_size]
const up = new Map()
let e = 0
for (let i = 0; i < count; i++) {
  for (let k = 0; k < s.nodes[i * N + f.edge_count]; k++, e++) {
    const o = e * E
    const type = et[0][s.edges[o + g.type]]
    if (type === 'weak') continue
    const to = s.edges[o + g.to_node] / N
    const label = type === 'element' || type === 'hidden' ? `[${s.edges[o + g.name_or_index]}]` : s.strings[s.edges[o + g.name_or_index]]
    if (!up.has(to)) up.set(to, [])
    if (up.get(to).length < 6) up.get(to).push([i, label])
  }
}
let total = 0
const by = new Map()
const byType = new Map()
for (let i = 0; i < count; i++) {
  const z = size(i)
  total += z
  const t = nt[0][s.nodes[i * N + f.type]]
  byType.set(t, (byType.get(t) ?? 0) + z)
  if (z < 200000) continue
  // 붙든 쪽을 여섯 단계까지 거슬러 이름을 잇는다
  const path = []
  let at = i
  const seen = new Set([i])
  for (let d = 0; d < 7; d++) {
    const r = (up.get(at) ?? []).find(([n, l]) => !seen.has(n) && l !== '__proto__')
    if (!r) break
    seen.add(r[0])
    path.push(`${name(r[0]).slice(0, 28)}.${String(r[1]).replace(/\d+/g, '#').slice(0, 20)}`)
    at = r[0]
  }
  const key = path.join(' < ')
  const q = by.get(key) ?? [0, 0]
  by.set(key, [q[0] + z, q[1] + 1])
}
console.log(
  '모두',
  (total / 1e6).toFixed(0),
  'MB',
  [...byType]
    .sort((a, c) => c[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `${k} ${(v / 1e6).toFixed(0)}`)
    .join(', '),
)
for (const [k, [z, n]] of [...by].sort((a, c) => c[1][0] - a[1][0]).slice(0, Number(arg('--top', 28))))
  console.log((z / 1e6).toFixed(1).padStart(7), String(n).padStart(5), k)
process.exit(0)
