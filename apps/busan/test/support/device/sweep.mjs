// 화각을 차례로 돌며 콘솔 오류를 모으고, 그리기 물체마다 화소 단계에 묶인 그림 수를 센다.
// 실행: node sweep.mjs <이름> <화각,...> [--q "webgl&time=night"] [--clamp] [--shots]
// --clamp: WebGPU 어댑터 한도를 기본값(표본 그림 16, 배열 층 256, 그림 8192, 버퍼 256MB)으로 보이게 해 기본 한도 기기를 흉내 낸다.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, collect, launch, SHOTS, takeSlot, tally, URL0, waitReady, WORK } from './lib.mjs'

const name = process.argv[2]
const views = process.argv[3].split(',')
const q = arg('--q', '')
const CLAMP = `(() => {
  if (!navigator.gpu) return
  const D = { maxSampledTexturesPerShaderStage: 16, maxSamplersPerShaderStage: 16, maxTextureArrayLayers: 256, maxTextureDimension2D: 8192, maxTextureDimension3D: 2048, maxBufferSize: 268435456, maxStorageBufferBindingSize: 134217728, maxUniformBufferBindingSize: 65536, maxInterStageShaderVariables: 16, maxColorAttachmentBytesPerSample: 32, maxVertexBuffers: 8, maxVertexAttributes: 16, maxBindingsPerBindGroup: 1000 }
  const orig = navigator.gpu.requestAdapter.bind(navigator.gpu)
  navigator.gpu.requestAdapter = async (o) => {
    const a = await orig(o)
    if (!a) return a
    const limits = new Proxy(a.limits, { get: (t, k) => (k in D ? D[k] : Reflect.get(t, k)) })
    return new Proxy(a, {
      get(t, k) {
        if (k === 'limits') return limits
        if (k === 'requestDevice') return async (desc = {}) => {
          const d = await t.requestDevice({ ...desc, requiredLimits: { ...D, ...(desc.requiredLimits ?? {}), ...Object.fromEntries(Object.entries(desc.requiredLimits ?? {}).map(([k2, v]) => [k2, k2 in D ? Math.min(v, D[k2]) : v])) } })
          window.__limits = Object.fromEntries(Object.keys(D).map((k2) => [k2, d.limits[k2]]))
          d.addEventListener('uncapturederror', (e) => console.error('GPU검증: ' + String(e.error?.message).slice(0, 500)))
          return d
        }
        const v = Reflect.get(t, k)
        return typeof v === 'function' ? v.bind(t) : v
      },
    })
  }
})()`
const COUNT = `(() => {
  const r = window.__busan.renderer
  const set = r._objects?._renderObjects
  if (!set) return { error: '그리기 물체 목록을 찾지 못함' }
  const rows = new Map()
  let n = 0
  for (const ro of set) {
    let groups
    try { groups = ro.getBindings() } catch { continue }
    n++
    let frag = 0, vert = 0, ubo = 0
    for (const g of groups) for (const bd of g.bindings) {
      if (bd.isSampledTexture) { if (bd.visibility & 2) frag++; if (bd.visibility & 1) vert++ }
      else if (bd.isUniformBuffer || bd.isUniformsGroup) ubo++
    }
    const o = ro.object
    const path = [o.name, o.parent?.name, o.parent?.parent?.name, o.parent?.parent?.parent?.name].filter(Boolean).join('<').replace(/x\\d\\d_y\\d\\d/g, 'TILE').replace(/\\d+/g, '#').slice(0, 60)
    const m = ro.material
    const key = (m.name || m.constructor.name) + ' @ ' + (path || o.type) + (ro.context?.renderTarget ? ' [' + (ro.passId ?? 'rt') + ']' : '')
    const e = rows.get(key)
    if (!e || frag > e.frag) rows.set(key, { frag, vert, ubo, n: (e?.n ?? 0) + 1 })
    else e.n++
  }
  const list = [...rows].map(([k, v]) => ({ k, ...v })).sort((a, b) => b.frag - a.frag)
  return { objects: n, kinds: list.length, max: list[0]?.frag, over16: list.filter((x) => x.frag > 16), near: list.filter((x) => x.frag >= 13 && x.frag <= 16), hist: list.reduce((h, x) => ((h[x.frag] = (h[x.frag] ?? 0) + 1), h), {}), top: list.slice(0, 14) }
})()`

const free = await takeSlot()
const b = await launch()
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const log = collect(p)
if (process.argv.includes('--clamp')) await p.addInitScript(CLAMP)
await p.goto(`${URL0}?view=${views[0]}&freeze&dpr=1&${q}`)
const out = { name, q, clamp: process.argv.includes('--clamp'), views: [] }
let first = true
for (const v of views) {
  const from = log.length
  const t0 = Date.now()
  if (!first)
    await p
      .evaluate((id) => {
        window.__busan.ready = false
        window.__busan.go(id)
      }, v)
      .catch((e) => log.push('go 실패: ' + String(e).slice(0, 200)))
  first = false
  await p.waitForTimeout(500)
  const ok = await waitReady(p, 70000)
  await p.waitForTimeout(1500)
  const info = await p.evaluate(() => ({ ...(window.__busan?.info ?? {}), webgpu: window.__busan?.webgpu })).catch(() => null)
  const count = await p.evaluate(COUNT).catch((e) => ({ error: String(e).slice(0, 300) }))
  if (process.argv.includes('--shots')) await p.screenshot({ path: join(SHOTS, `device_${name}_${v}.png`) })
  const errs = tally(log.slice(from))
  out.views.push({ view: v, ok, sec: (Date.now() - t0) / 1000, tri: info?.triangles, draws: info?.draws, webgpu: info?.webgpu, count, errs })
  console.log(
    v,
    ok ? '준비됨' : '시간 초과',
    ((Date.now() - t0) / 1000).toFixed(1) + '초',
    'tri',
    info?.triangles,
    'draws',
    info?.draws,
    '물체',
    count.objects,
    '최대 그림',
    count.max,
    '16 초과',
    count.over16?.length,
    count.error ?? '',
  )
  for (const x of count.over16 ?? []) console.log('    >16:', x.frag, x.k, `(${x.n})`)
  errs.slice(0, 6).forEach((l) => console.log('   !', l.slice(0, 500)))
}
out.limits = await p.evaluate(() => window.__limits ?? null).catch(() => null)
console.log('한도', JSON.stringify(out.limits))
writeFileSync(join(WORK, `sweep_${name}.json`), JSON.stringify(out, null, 1))
await b.close()
free()
