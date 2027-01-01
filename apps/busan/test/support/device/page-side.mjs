// 페이지 안에서 도는 조각들(문자열로 주입한다).

/** GPUDevice의 createTexture/createBuffer를 감싸 살아 있는 그림과 버퍼의 바이트를 센다(three의 장부와 따로 잰 값). */
export const LEDGER = `(() => {
  if (!navigator.gpu || !window.GPUDevice) return
  const BPP = { r8unorm:1, r8snorm:1, r8uint:1, rg8unorm:2, rgba8unorm:4, 'rgba8unorm-srgb':4, bgra8unorm:4, 'bgra8unorm-srgb':4, r16float:2, rg16float:4, rgba16float:8, r32float:4, rg32float:8, rgba32float:16, depth32float:4, depth24plus:4, 'depth24plus-stencil8':4, 'depth32float-stencil8':8, depth16unorm:2, rg11b10ufloat:4, rgb10a2unorm:4, r16unorm:2, rg16unorm:4, rgba16unorm:8, r16uint:2, r32uint:4, rgba8snorm:4, rgba8uint:4, rgb9e5ufloat:4, 'bc1-rgba-unorm':0.5, 'bc1-rgba-unorm-srgb':0.5, 'etc2-rgb8unorm':0.5, 'etc2-rgb8unorm-srgb':0.5 }
  const L = (window.__ledger = { tex: new Map(), buf: new Map(), n: 0, made: { tex: 0, buf: 0 }, unknown: new Set() })
  const ct = GPUDevice.prototype.createTexture
  GPUDevice.prototype.createTexture = function (d) {
    const t = ct.call(this, d)
    const s = d.size
    const w = s.width ?? s[0], h = s.height ?? s[1] ?? 1, z = s.depthOrArrayLayers ?? s[2] ?? 1
    const mips = d.mipLevelCount ?? 1, samples = d.sampleCount ?? 1
    let px = 0
    for (let i = 0; i < mips; i++) px += Math.max(1, w >> i) * Math.max(1, h >> i) * (d.dimension === '3d' ? Math.max(1, z >> i) : z)
    if (!(d.format in BPP)) L.unknown.add(d.format)
    const id = ++L.n
    L.tex.set(id, { w, h, z, mips, samples, format: d.format, dim: d.dimension ?? '2d', usage: d.usage, label: d.label ?? '', from: window.__stacks ? (new Error().stack ?? '').split('\\n').slice(2, 14).map((l) => l.trim().replace(/^at /, '').replace(/\\(.*\\/([^/?]+)[^:]*:(\\d+).*/, '$1:$2')).join(' < ') : '', bytes: px * (BPP[d.format] ?? 4) * samples })
    L.made.tex++
    const destroy = t.destroy.bind(t)
    t.destroy = () => { L.tex.delete(id); destroy() }
    return t
  }
  const cb = GPUDevice.prototype.createBuffer
  GPUDevice.prototype.createBuffer = function (d) {
    const b = cb.call(this, d)
    const id = ++L.n
    L.buf.set(id, { size: d.size, usage: d.usage, label: d.label ?? '' })
    L.made.buf++
    const destroy = b.destroy.bind(b)
    b.destroy = () => { L.buf.delete(id); destroy() }
    return b
  }
  L.report = (top = 0) => {
    const tex = [...L.tex.values()]
    const buf = [...L.buf.values()]
    const sum = (a, f) => a.reduce((s, x) => s + f(x), 0)
    const MB = (n) => Math.round(n / 1e5) / 10
    const target = (t) => (t.usage & 0x10) !== 0
    const kind = (b) => (b.usage & 0x20 ? 'vertex' : b.usage & 0x10 ? 'index' : b.usage & 0x40 ? 'uniform' : b.usage & 0x80 ? 'storage' : 'other')
    const bufBy = {}
    for (const b of buf) bufBy[kind(b)] = (bufBy[kind(b)] ?? 0) + b.size
    const r = {
      texMB: MB(sum(tex, (t) => t.bytes)),
      texCount: tex.length,
      targetMB: MB(sum(tex.filter(target), (t) => t.bytes)),
      targetCount: tex.filter(target).length,
      sampledMB: MB(sum(tex.filter((t) => !target(t)), (t) => t.bytes)),
      bufMB: MB(sum(buf, (b) => b.size)),
      bufCount: buf.length,
      bufBy: Object.fromEntries(Object.entries(bufBy).map(([k, v]) => [k, MB(v)])),
      made: { ...L.made },
      unknown: [...L.unknown],
    }
    r.totalMB = Math.round((r.texMB + r.bufMB) * 10) / 10
    if (top) r.top = tex.sort((a, b) => b.bytes - a.bytes).slice(0, top).map((t) => \`\${MB(t.bytes)}MB \${t.w}x\${t.h}x\${t.z} \${t.format} mips\${t.mips}\${t.samples > 1 ? ' x' + t.samples : ''}\${target(t) ? ' [target]' : ''} \${t.label} \${t.from}\`)
    return r
  }
})()`

/** 여러 프레임에 걸쳐 삼각형 수와 그리기 수의 중앙값을 읽는다. */
export const SNAP = `(async (frames = 40) => {
  const b = window.__busan
  const tri = [], draws = [], ms = []
  for (let i = 0; i < frames; i++) {
    await new Promise((r) => requestAnimationFrame(r))
    tri.push(b.info.triangles); draws.push(b.info.draws); ms.push(b.frameMs)
  }
  const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
  const size = b.renderer.getDrawingBufferSize(new (b.camera.position.constructor)())
  const m = b.renderer.info.memory
  if (typeof gc === 'function') gc()
  return {
    webgpu: b.webgpu,
    level: b.governor.level,
    buffer: [size.x, size.y],
    pixels: size.x * size.y,
    ratio: b.renderer.getPixelRatio(),
    tri: med(tri), triMin: Math.min(...tri), triMax: Math.max(...tri),
    draws: med(draws),
    frameMs: Math.round(med(ms) * 10) / 10,
    tiles: (({ a, c, d }) => ({ a, c, d }))(b.streamer.stats()),
    range: { ...b.streamer.range },
    shadows: b.look.sun.castShadow,
    three: { totalMB: Math.round((m.total ?? 0) / 1e5) / 10, texMB: Math.round((m.texturesSize ?? 0) / 1e5) / 10, attrMB: Math.round(((m.attributesSize ?? 0) + (m.indexAttributesSize ?? 0)) / 1e5) / 10, textures: m.textures, geometries: m.geometries },
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e5) / 10 : null,
    ledger: window.__ledger?.report?.() ?? null,
    cpu: b.info.cpu,
    gpu: b.gpu?.() ?? null,
  }
})`
