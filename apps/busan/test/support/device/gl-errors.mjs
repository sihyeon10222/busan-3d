// WebGL2에서 그리기마다 gl.getError()를 읽어 오류를 낸 물체를 찾는다(콘솔 경고는 어느 물체인지 알려 주지 않는다). 느리다.
// 실행: node gl-errors.mjs <화각> [--q "tier=2"] [--slow 4]
import { arg, collect, launch, takeSlot, tally, URL0, waitReady } from './lib.mjs'

const HOOK = `(() => {
  const b = window.__busan
  const be = b.renderer.backend
  const gl = be.gl
  const orig = be.draw.bind(be)
  const bad = (window.__glBad = {})
  be.draw = (ro, info) => {
    orig(ro, info)
    const e = gl.getError()
    if (!e) return
    const o = ro.object
    const g = ro.geometry
    const tag = (a) => a.array.length + ':' + (be.get(a.isInterleavedBufferAttribute ? a.data : a).bufferGPU ? 'G' : '-') + (a.isInstancedBufferAttribute ? 'I' : '')
    const key = [o.name, o.parent?.name, o.parent?.parent?.name].join('<') + ' | ' + (ro.material?.name ?? '') + ' | ' + g.type + ' | ' + Object.entries(g.attributes).map(([k, a]) => k + '=' + tag(a)).join(',') + ' idx=' + (g.index ? tag(g.index) : 'none') + ' | 프레임 ' + b.frames
    bad[key] = (bad[key] ?? 0) + 1
  }
})()`
const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const log = collect(p)
// 느린 기기에서만 드러나는 차례 문제를 보려고 CPU를 늦춘다
if (arg('--slow', '')) await (await p.context().newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: Number(arg('--slow', 1)) })
await p.goto(`${URL0}?view=${process.argv[2]}&freeze&dpr=1&webgl&${arg('--q', '')}`)
await p.waitForFunction(() => window.__busan?.renderer, null, { timeout: 60000, polling: 20 })
await p.evaluate(HOOK)
console.log(process.argv[2], (await waitReady(p, 120000)) ? '준비됨' : '시간 초과')
await p.waitForTimeout(3000)
// --at "동,지면 위 높이,남,방위,숙임": 준비된 뒤 자리를 옮겨 본다(shot.mjs와 같은 뜻). 타일과 구역이 바뀔 때의 오류를 본다
if (arg('--at', '')) {
  const [x, h, z, az, pitch] = arg('--at', '').split(',').map(Number)
  await p.evaluate(
    `{const b=__busan,c=b.camera;const g=b.controls.groundAt(${x},${z});c.position.set(${x},g+${h},${z});const a=${az}*Math.PI/180,q=${pitch}*Math.PI/180;c.lookAt(${x}+Math.sin(a)*Math.cos(q)*100,g+${h}-Math.sin(q)*100,${z}-Math.cos(a)*Math.cos(q)*100);c.updateMatrixWorld()}`,
  )
  await p.waitForTimeout(9000)
}
for (const [k, n] of Object.entries(await p.evaluate(() => window.__glBad)).slice(0, 20)) console.log(n + 'x', k)
tally(log)
  .slice(0, 6)
  .forEach((l) => console.log('   !', l))
await b.close()
free()
