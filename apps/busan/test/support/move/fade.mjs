// 걷기를 켠 채 가장 가까운 나무와 세워 둔 차 바로 앞에 서서 찍는다. 눈앞의 것이 옅어지는지 본다.
// 실행: node fade.mjs <이름> [--q "tier=0&nearfade=0"] [--view jeonpo_cafe]
import { join } from 'node:path'
import { arg, collect, launch, opened, SHOTS, TAG, takeSlot, URL0 } from './lib.mjs'

const name = process.argv[2]
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })
const log = collect(p)
await p.goto(`${URL0}?view=${arg('--view', 'jeonpo_cafe')}&${arg('--q', '')}`)
await opened(p)
await p.waitForTimeout(9000)
for (const [kind, away] of [
  ['tree', 0.9],
  ['sedan', 1.5],
]) {
  const at = await p.evaluate(
    ({ kind, away }) => {
      const b = window.__busan
      const c = b.camera
      let best = null
      b.scene.traverse((o) => {
        // 세워 둔 차도 가까이에서는 흐르는 묶음(iNow)이 그린다
        const a = o.geometry?.getAttribute?.(kind === 'tree' ? 'iPos' : 'iNow')
        const label = `${o.name} ${o.parent?.name} ${o.material?.name}`
        if (!a || !a.array.length || (kind === 'tree' ? o.material?.name !== 'tree' : !/sedan|suv/.test(label))) return
        for (let i = 0; i < (o.geometry.instanceCount ?? 0); i++) {
          const [x, y, z] = [a.array[i * 4], a.array[i * 4 + 1], a.array[i * 4 + 2]]
          const d = Math.hypot(x - c.position.x, z - c.position.z)
          if (d > 3 && (!best || d < best.d)) best = { d, x, y, z, label }
        }
      })
      if (!best) return null
      const pose = b.director.pose()
      const from = Math.atan2(c.position.x - best.x, c.position.z - best.z)
      pose.position.set(best.x + Math.sin(from) * away, best.y + 1.7, best.z + Math.cos(from) * away)
      pose.yaw = from
      pose.pitch = -0.05
      b.director.jump(pose)
      b.controls.walls = undefined
      b.controls.walking = true
      return best
    },
    { kind, away },
  )
  await p.waitForTimeout(2500)
  await p.screenshot({ path: join(SHOTS, `${TAG}fade_${name}_${kind}.png`) })
  console.log(name, kind, JSON.stringify(at))
}
log()
await b.close()
free()
