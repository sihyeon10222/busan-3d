// GPU 프로세스의 물리 메모리를 갈래별로 나눈다: 빈 쪽, 빈 WebGPU 쪽, 앱. macOS footprint의 분류를 그대로 적고 앱이 만든 그림·버퍼의 장부(ledger)와 견준다.
// 실행: node mem-split.mjs <이름> [--views gw_b,seomyeon_S4] [--q "tier=3"] [--size 390x844] [--dpr 3] [--settle 12000] [--only app]
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LEDGER, SNAP } from '../device/page-side.mjs'
import { arg, collect, flag, launch, opened, takeSlot, URL0, WORK } from './lib.mjs'

const MARK = `--busan-move-probe=${process.pid}`
const run = (c, a) => execFileSync(c, a, { maxBuffer: 1 << 26 }).toString()
const size = (s) => {
  const m = /([\d.]+)\s*(B|KB|MB|GB)/.exec(s)
  return m ? Number(m[1]) * { B: 1e-6, KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]] : 0
}
/** 이 스크립트가 띄운 크롬의 GPU 프로세스: 전체와, 큰 분류 순서 */
const gpuSplit = () => {
  const rows = run('ps', ['-axo', 'pid=,ppid=,command='])
    .split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
    .filter(Boolean)
  const main = rows.find((r) => r[3].includes(MARK) && !r[3].includes('--type='))
  const pid = rows.find((r) => r[2] === main?.[1] && r[3].includes('--type=gpu-process'))?.[1]
  if (!pid) return null
  const text = run('footprint', [pid])
  const total = size(/Footprint:\s+([\d.]+\s+\w+)/.exec(text)?.[1] ?? '')
  const kinds = {}
  for (const l of text.split('\n')) {
    // 지저분한 쪽(dirty) 열이 맨 앞이다
    const m = /^\s*([\d.]+ (?:B|KB|MB|GB))\s+[\d.]+ (?:B|KB|MB|GB)\s+[\d.]+ (?:B|KB|MB|GB)\s+\d+\s+(.+?)\s*$/.exec(l)
    if (m && size(m[1]) >= 2) kinds[m[2]] = Math.round(size(m[1]))
  }
  return { total: Math.round(total), kinds }
}

/** 만든 셰이더와 파이프라인의 수, WGSL 글자 수 */
const SHADERS = `(() => {
  const c = (window.__sh = { modules: 0, chars: 0, pipelines: 0 })
  const m = GPUDevice.prototype.createShaderModule
  GPUDevice.prototype.createShaderModule = function (d) { c.modules++; c.chars += d.code.length; return m.call(this, d) }
  for (const k of ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync']) {
    const f = GPUDevice.prototype[k]
    GPUDevice.prototype[k] = function (d) { c.pipelines++; return f.call(this, d) }
  }
})()`

const WRITE = `(() => {
  const make = GPUDevice.prototype.createBuffer
  const real = new WeakMap()
  GPUDevice.prototype.createBuffer = function (d) {
    if (!d.mappedAtCreation) return make.call(this, d)
    const b = make.call(this, { ...d, mappedAtCreation: false, usage: d.usage | GPUBufferUsage.COPY_DST })
    const a = new ArrayBuffer(d.size)
    const queue = this.queue
    b.getMappedRange = () => a
    b.unmap = () => queue.writeBuffer(b, 0, a)
    return b
  }
})()`

const name = process.argv[2]
const [width, height] = arg('--size', '1280x720').split('x').map(Number)
const q = arg('--q', 'tier=3')
const out = []
const put = (r) => (out.push(r), console.log(JSON.stringify(r)))
const page = async (f) => {
  const free = await takeSlot()
  const b = await launch([MARK, '--js-flags=--expose-gc', '--enable-precise-memory-info'])
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('--dpr', 1)) })
  const log = collect(p)
  await f(p)
  log()
  await b.close()
  free()
}
if (arg('--only', '') !== 'app') {
  await page(async (p) => {
    await p.goto('about:blank')
    await p.waitForTimeout(3000)
    put({ what: '빈 쪽', gpu: gpuSplit() })
    await p.goto(URL0 + 'data/tiles.json')
    await p.evaluate(async () => {
      const d = await (await navigator.gpu.requestAdapter()).requestDevice()
      const c = document.body.appendChild(document.createElement('canvas'))
      c.width = innerWidth * devicePixelRatio
      c.height = innerHeight * devicePixelRatio
      const x = c.getContext('webgpu')
      x.configure({ device: d, format: navigator.gpu.getPreferredCanvasFormat() })
      const tick = () => {
        const e = d.createCommandEncoder()
        e.beginRenderPass({
          colorAttachments: [{ view: x.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 1, 0, 1] }],
        }).end()
        d.queue.submit([e.finish()])
        requestAnimationFrame(tick)
      }
      tick()
    })
    await p.waitForTimeout(3000)
    put({ what: '빈 WebGPU 쪽', gpu: gpuSplit() })
  })
}
for (const v of arg('--views', 'gw_b,seomyeon_S4').split(','))
  await page(async (p) => {
    await p.addInitScript(LEDGER)
    // --patch write: 정점 버퍼를 만들 때 바로 매핑하지 않고 줄로 써 넣는다. 매핑에 쓰는 공유 메모리의 몫을 가려내는 시험
    if (arg('--patch', '') === 'write') await p.addInitScript(WRITE)
    await p.addInitScript(SHADERS)
    await p.goto(`${URL0}?view=${v}&${q}`)
    await opened(p)
    const early = gpuSplit()
    await p.waitForTimeout(Number(arg('--settle', 12000)))
    const s = await p.evaluate(`${SNAP}(30)`)
    const before = gpuSplit()
    // --drop: three가 쥔 셰이더 모듈을 놓고 쓰레기를 치운 뒤의 크기를 본다
    if (flag('--drop')) {
      console.log(
        '놓은 모듈',
        await p.evaluate(async () => {
          const r = window.__busan.renderer
          let n = 0
          for (const map of Object.values(r._pipelines.programs))
            for (const g of map.values()) if (r.backend.get(g).module) (n++, (r.backend.get(g).module = { module: null, entryPoint: 'main' }))
          for (let i = 0; i < 4; i++) {
            gc()
            await new Promise((r) => setTimeout(r, 1500))
          }
          return n
        }),
      )
    }
    put({
      what: v,
      shaders: await p.evaluate(() => window.__sh),
      before,
      q,
      opened: early?.total,
      gpu: gpuSplit(),
      three: s.three,
      heap: s.heapMB,
      ledger: {
        tex: s.ledger?.texMB,
        target: s.ledger?.targetMB,
        buf: s.ledger?.bufMB,
        pipelines: await p.evaluate(() => window.__busan.renderer._pipelines?.pipelines?.size ?? null),
      },
      buffer: s.buffer,
      tri: s.tri,
      draws: s.draws,
      tiles: s.tiles,
    })
  })
writeFileSync(join(WORK, `mem_${name}.json`), JSON.stringify(out, null, 1))
