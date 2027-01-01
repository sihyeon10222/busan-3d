// 만들어진 차로와 버스 노선에서 차와 버스를 오래 굴려, 서로 물려 멈추거나 겹치지 않는지 본다. 화면은 띄우지 않는다.
// 실행: node test/support/traffic.mjs [--seconds 1500] [--seeds 1,2,3] [--cars 64] [--nobus]   (build_life.py 다음. 씨앗마다 20초쯤)
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const SECONDS = Number(arg('--seconds', 1500))
const raw = (name) => {
  const b = readFileSync(join(root, `work/raw/campus/${name}.raw`))
  const n = b.readUInt32LE(4)
  return { head: JSON.parse(b.subarray(8, 8 + n).toString()), data: b.subarray(8 + n) }
}
const server = await createServer({
  root,
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
})
const { TrafficSim, makeRandom } = await server.ssrLoadModule('/src/features/campus/lib/traffic-sim.ts')
const t = raw('traffic')
const s = t.head.sections.find((q) => q.name === 'lane_pos')
const all = new Int16Array(t.data.buffer.slice(t.data.byteOffset + s.off, t.data.byteOffset + s.off + s.count * s.comps * 2))
let from = 0
const lanes = t.head.lanes.map((l) => {
  const pts = new Float32Array(l.n * 2)
  for (let i = 0; i < l.n; i++, from++) pts.set([all[from * 4] / t.head.scale[0], all[from * 4 + 1] / t.head.scale[0]], i * 2)
  return { pts, speed: l.speed, next: l.next }
})
let bad = 0
for (const seed of arg('--seeds', '1,2,3').split(',').map(Number)) {
  const random = makeRandom(seed)
  const sim = new TrafficSim(lanes, t.head.zones, random, t.head.rings)
  const bus = process.argv.includes('--nobus') ? null : sim.addBus(10.8, 1.25, t.head.bus.lanes, t.head.bus.stops, 14)
  for (let i = 0; i < Number(arg('--cars', 64)); i++) sim.add(0, 4.4 + random() * 0.6)
  let longest = 0
  let near = Infinity
  let busStill = 0
  let busLongest = 0
  let trips = 0
  let last = 0
  let ran = 0
  const dt = 1 / 20
  for (let k = 0; k < SECONDS / dt; k++) {
    sim.step(dt)
    if (bus) {
      const { next, left } = bus.route
      if (next !== last) trips++
      last = next
      busStill = bus.v < 0.05 && !(left < 14) ? busStill + dt : 0
      busLongest = Math.max(busLongest, busStill)
    }
    if (k % 10) continue
    const rings = sim.cars.map((c) => sim.circles(c))
    for (const [i, c] of sim.cars.entries()) {
      if (c !== bus) longest = Math.max(longest, c.still)
      ran += c.v * dt * 10
      for (let j = i + 1; j < sim.cars.length; j++)
        for (const p of rings[i]) for (const q of rings[j]) near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1]) - p[2] - q[2])
    }
  }
  const stuck = sim.cars.filter((c) => c.still > 60 && c !== bus).length
  const ok = longest < 90 && busLongest < 90 && near > -0.35
  if (!ok) bad++
  console.log(
    `${ok ? '통과' : '실패'} 씨앗 ${seed}: 차 ${sim.cars.length}대, 가장 오래 선 차 ${longest.toFixed(0)}초, 끝날 때 60초 넘게 선 차 ${stuck}대, 가장 가까운 틈 ${near.toFixed(2)}m, 버스가 막힌 시간 ${busLongest.toFixed(0)}초, 버스가 떠난 정류장 ${trips}곳, 차의 평균 ${(ran / SECONDS / sim.cars.length).toFixed(1)}m/s`,
  )
  if (stuck)
    console.log(
      '   선 자리',
      sim.cars
        .filter((c) => c.still > 60 && c !== bus)
        .slice(0, 8)
        .map((c) => {
          const p = [0, 0, 0]
          sim.place(c, 0, p)
          return p
            .slice(0, 2)
            .map((v) => Math.round(v))
            .join(',')
        })
        .join('  '),
    )
}
await server.close()
process.exit(bad ? 1 : 0)
