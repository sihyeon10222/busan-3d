// 카메라를 멈춘 채 걷는 사람이 지나는 자리를 잘라 이어 찍는다. 위 줄은 movers를 끈 것, 아래 줄은 켠 것이다.
// 실행: node ghost.mjs <이름> [--view jeonpo_cafe] [--clip 300,360,300,120] [--shots 5] [--dpr 1] [--q "tier=0"]
import { join } from 'node:path'
import { arg, collect, launch, opened, SHOTS, TAG, takeSlot, URL0 } from './move/lib.mjs'

const [x, y, width, height] = arg('--clip', '300,360,300,120').split(',').map(Number)
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(arg('--dpr', 1)) })
const log = collect(p)
await p.goto(`${URL0}?${arg('--q', 'tier=0')}`)
await opened(p)
await p.waitForTimeout(4000)
await p.evaluate((v) => window.__busan.go(v), arg('--view', 'jeonpo_cafe'))
await p.waitForTimeout(9000)
for (const on of [0, 1]) {
  await p.evaluate((v) => (window.__busan.post.tune.moverStrength.value = v), on)
  if (on && arg('--js', '')) await p.evaluate(arg('--js', ''))
  await p.waitForTimeout(2500)
  for (let k = 0; k < Number(arg('--shots', 5)); k++) {
    await p.waitForTimeout(900)
    await p.screenshot({ path: join(SHOTS, `${TAG}ghost_${process.argv[2]}_${on}_${k}.png`), clip: { x, y, width, height } })
  }
  const w = await p.evaluate(() => [window.__busan.post.tune.frameWeight.value, window.__busan.frameMs])
  console.log(on ? '켬' : '끔', '몫', w[0].toFixed(3), '프레임', w[1].toFixed(1), 'ms')
}
log()
await b.close()
free()
