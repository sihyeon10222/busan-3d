// 구역 밖의 눈높이 자리마다 걸음을 셈으로 돌려(화면은 그대로) 지나간 자리를 적는다. 벽을 뚫었는지는 walk-check.py가 센다.
// 실행: node walk.mjs <이름> [--q "walls=0"] [--views a,b] [--sec 60]
//   ahead: 앞으로만 간다. turns: 4초마다 고개를 돌리며 달린다(갇히는지 본다)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, collect, launch, opened, takeSlot, URL0, WORK } from './lib.mjs'

const name = process.argv[2]
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 })
const log = collect(p)
await p.goto(`${URL0}?view=choryang_alley&tier=3&${arg('--q', '')}`)
await opened(p)
await p.waitForTimeout(2000)
const out = await p.evaluate(
  async ({ only, sec }) => {
    const b = window.__busan
    const { viewPose } = await import('/src/app/view.ts')
    const { createShore } = await import('/src/app/shoreline.ts')
    const { loadBin } = await import('/src/shared/lib/loader.ts')
    b.controls.shore ??= createShore(await loadBin('walk/shore.bin'))
    const views = (await fetch('/data/views.json').then((r) => r.json())).filter(
      (v) => !v.zone && (only ? only.includes(v.id) : v.pos[1] - b.controls.groundAt(v.pos[0], v.pos[2]) < 6),
    )
    const c = b.controls
    const cam = b.camera
    const out = []
    for (const v of views)
      for (const mode of ['ahead', 'turns']) {
        const pose = viewPose(v)
        await b.walkFloor.ready(pose.position.x, pose.position.z)
        b.director.jump(pose)
        c.walking = true
        c.keys.add('KeyW')
        if (mode === 'turns') c.keys.add('ShiftLeft')
        const path = []
        const dt = 1 / 30
        for (let i = 0; i < sec / dt; i++) {
          if (i % 60 === 0) await b.walkFloor.ready(cam.position.x, cam.position.z)
          if (mode === 'turns' && i % 120 === 119) c.yaw = c.wantYaw = c.yaw + (((i / 120) | 0) % 3 === 2 ? 2.4 : -1.15)
          c.update(dt)
          path.push([cam.position.x, cam.position.y, cam.position.z].map((x) => Math.round(x * 1000) / 1000))
        }
        c.keys.clear()
        c.walking = false
        out.push({ v: v.id, mode, path })
      }
    return out
  },
  { only: arg('--views', '')?.split(',').filter(Boolean).length ? arg('--views', '').split(',') : null, sec: Number(arg('--sec', 60)) },
)
writeFileSync(join(WORK, `walk_${name}.json`), JSON.stringify(out))
console.log(name, '걸음', out.length)
log()
await b.close()
free()
