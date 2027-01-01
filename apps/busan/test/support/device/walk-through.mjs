// 눈높이로 달리며(11m/s) 모퉁이를 도는 동안의 화면을 이어 찍는다. 가려졌던 먼 건물이 늦게 켜져 빈자리가 보이는지 본다.
// 실행: node walk-through.mjs <이름> "<주소 뒤 질의>" [--from "동,남(three z),방위"] [--legs "100,90,80"] [--every 700]
//   legs: 앞으로 갈 거리(m), 돌 각도(도, 오른쪽이 양수), 다시 갈 거리... 를 번갈아 적는다
// 결과: shots/device2_walk_<이름>_<번호>.png와, 매 프레임 "가려진 것으로 친 타일이 보이게 바뀐" 수
import { join } from 'node:path'
import { arg, collect, launch, SHOTS, takeSlot, tally, URL0, waitOpened } from './lib.mjs'

const name = process.argv[2]
const q = process.argv[3] ?? ''
const [x, z, az] = arg('--from', '-1501,-4660,171').split(',').map(Number)
const legs = arg('--legs', '110,-80,90').split(',').map(Number)
const every = Number(arg('--every', 700))
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })
const log = collect(p)
await p.goto(`${URL0}?view=${arg('--view', 'seomyeon_S4')}${q ? '&' + q : ''}`)
await waitOpened(p)
await p.waitForTimeout(16000)
await p.evaluate(
  ({ x, z, az, legs }) => {
    const b = window.__busan
    const S = 11
    const TURN = 70
    let [px, pz, a, k, done] = [x, z, az, 0, 0]
    let last = performance.now()
    let hidden = new Set()
    const out = (window.__walk = { end: false, shown: 0, log: [] })
    const pose = { ...b.director.pose() }
    const step = () => {
      const now = performance.now()
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (k < legs.length) {
        const turning = k % 2 === 1
        const d = Math.min(Math.abs(legs[k]) - done, dt * (turning ? TURN : S))
        if (turning) a += Math.sign(legs[k]) * d
        else {
          px += Math.sin((a * Math.PI) / 180) * d
          pz -= Math.cos((a * Math.PI) / 180) * d
        }
        done += d
        if (done >= Math.abs(legs[k]) - 1e-6) [k, done] = [k + 1, 0]
      } else out.end = true
      const at = pose.position.clone().set(px, b.controls.groundAt(px, pz) + 1.7, pz)
      b.director.jump({ ...pose, position: at, yaw: (-a * Math.PI) / 180, pitch: 0.03, roll: 0 })
      const next = new Set(b.streamer.tiles.filter((t) => t.group && !t.group.visible).map((t) => t.id))
      for (const id of hidden) if (!next.has(id)) out.shown++
      hidden = next
      if (!out.end) requestAnimationFrame(step)
    }
    step()
  },
  { x, z, az, legs },
)
let n = 0
for (; !(await p.evaluate(() => window.__walk.end)) && n < 40; n++) {
  await p.screenshot({ path: join(SHOTS, `device2_walk_${name}_${String(n).padStart(2, '0')}.png`) })
  await p.waitForTimeout(every)
}
console.log(name, q, '장', n, '켜진 타일', await p.evaluate(() => window.__walk.shown), JSON.stringify(await p.evaluate(() => window.__busan.streamer.stats())))
tally(log)
  .slice(0, 5)
  .forEach((l) => console.log('   !', l))
await b.close()
free()
