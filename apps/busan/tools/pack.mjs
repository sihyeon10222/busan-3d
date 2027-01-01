// raw 형상(scripts/web/webfmt.py) -> meshopt + gzip으로 묶은 .bin
// 실행: node web/tools/pack.mjs <폴더 이름, 예: tiles> [이름 앞부분 거르기]   (BUSAN_RAW, BUSAN_PUB로 입출력 폴더를 바꾼다)
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { MeshoptEncoder } from 'meshoptimizer'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// 갈래별 작업 공간은 BUSAN_RAW(읽을 raw 폴더)와 BUSAN_PUB(쓸 자료 폴더, 예: public/data/_v2/form)로 자기 폴더를 쓴다
const rawRoot = process.env.BUSAN_RAW ?? resolve(web, '../data/work/web/raw')
const outRoot = process.env.BUSAN_PUB ?? resolve(web, 'public/data')
const bytes = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, f32: 4 }

function pack(file, out) {
  const buf = readFileSync(file)
  const hlen = buf.readUInt32LE(4)
  const head = JSON.parse(buf.subarray(8, 8 + hlen).toString())
  const base = 8 + hlen
  const blobs = []
  const read = (s) => new Uint8Array(buf.buffer, buf.byteOffset + base + s.off, s.count * s.comps * bytes[s.type])
  // 색인마다(접두사가 같은 정점 흐름과 함께) 정점 순서를 캐시에 맞게 다시 놓는다. 그리기 묶음의 경계는 지킨다.
  const remap = {}
  for (const s of head.sections.filter((s) => s.kind === 'index')) {
    const p = s.name.split('_')[0]
    const idx = new Uint32Array(read(s).slice().buffer)
    const groups = head[`${p}_groups`] ?? [{ start: 0, count: idx.length }]
    const verts = head.sections.find((v) => v.name === `${p}_pos`).count
    for (const g of groups) {
      // reorderMesh는 색인을 0부터 촘촘히 다시 매기므로 순서만 가져온다
      const part = idx.slice(g.start, g.start + g.count)
      const [order] = MeshoptEncoder.reorderMesh(part, true, true)
      const back = new Uint32Array(verts)
      const seen = new Uint32Array(verts).fill(0xffffffff)
      idx.slice(g.start, g.start + g.count).forEach((v) => (seen[v] = v))
      for (let v = 0; v < verts; v++) if (seen[v] !== 0xffffffff && order[v] !== undefined && order[v] !== 0xffffffff) back[order[v]] = v
      for (let i = 0; i < part.length; i++) idx[g.start + i] = back[part[i]]
    }
    // 처음 쓰이는 순서로 정점을 다시 놓아 압축과 읽기를 돕는다
    const order = new Uint32Array(verts).fill(0xffffffff)
    let n = 0
    for (let i = 0; i < idx.length; i++) {
      if (order[idx[i]] === 0xffffffff) order[idx[i]] = n++
      idx[i] = order[idx[i]]
    }
    remap[p] = { order, n, idx }
  }
  for (const s of head.sections) {
    const p = s.name.split('_')[0]
    let data = read(s)
    const size = s.comps * bytes[s.type]
    if (s.kind === 'index') {
      const small = remap[p].n <= 65535
      s.type = small ? 'u16' : 'u32'
      const arr = small ? Uint16Array.from(remap[p].idx) : remap[p].idx
      data = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(arr.buffer), arr.length, small ? 2 : 4)
      s.enc = 'mi'
    } else if (s.kind === 'vertex' && size % 4 === 0) {
      let v = data
      if (remap[p]) {
        const { order, n } = remap[p]
        v = new Uint8Array(n * size)
        for (let i = 0; i < s.count; i++) if (order[i] !== 0xffffffff) v.set(data.subarray(i * size, (i + 1) * size), order[i] * size)
        s.count = n
      }
      data = MeshoptEncoder.encodeVertexBuffer(v, s.count, size)
      s.enc = 'mv'
    } else s.enc = 'raw'
    delete s.kind
    blobs.push(data)
  }
  let off = 0
  head.sections.forEach((s, i) => {
    s.off = off
    s.len = blobs[i].length
    off += Math.ceil(s.len / 4) * 4
  })
  let h = Buffer.from(JSON.stringify(head))
  h = Buffer.concat([h, Buffer.alloc((4 - (h.length % 4)) % 4, 32)])
  const all = Buffer.alloc(8 + h.length + off)
  all.write('B3D1', 0, 'latin1')
  all.writeUInt32LE(h.length, 4)
  h.copy(all, 8)
  head.sections.forEach((s, i) => all.set(blobs[i], 8 + h.length + s.off))
  const gz = gzipSync(all, { level: 9 })
  writeFileSync(out, gz)
  return [buf.length, all.length, gz.length]
}

if (isMainThread) {
  const [dir, filter = ''] = process.argv.slice(2)
  const src = join(rawRoot, dir)
  mkdirSync(join(outRoot, dir), { recursive: true })
  const files = readdirSync(src).filter((f) => f.endsWith('.raw') && f.startsWith(filter))
  const n = Math.min(files.length, Math.max(1, availableParallelism() - 4))
  const t0 = performance.now()
  const sums = {}
  let next = 0
  await Promise.all(
    Array.from(
      { length: n },
      () =>
        new Promise((done, fail) => {
          const w = new Worker(fileURLToPath(import.meta.url), { workerData: { dir } })
          const send = () => (next < files.length ? w.postMessage(files[next++]) : (w.postMessage(null), done()))
          w.on('message', (m) => {
            if (m !== 'ready') {
              const k = m.f.replace('.raw', '').split('_').pop()
              sums[k] ??= [0, 0, 0, 0]
              m.r.forEach((v, i) => (sums[k][i] += v))
              sums[k][3]++
            }
            send()
          })
          w.on('error', fail)
        }),
    ),
  )
  for (const [k, v] of Object.entries(sums))
    console.log(k, v[3], '개, raw', (v[0] / 1e6).toFixed(1), 'MB, meshopt', (v[1] / 1e6).toFixed(1), 'MB, gzip', (v[2] / 1e6).toFixed(1), 'MB')
  console.log(((performance.now() - t0) / 1000).toFixed(1), '초')
} else {
  await MeshoptEncoder.ready
  const { dir } = workerData
  parentPort.on('message', (f) => {
    if (f === null) process.exit(0)
    parentPort.postMessage({ f, r: pack(join(rawRoot, dir, f), join(outRoot, dir, basename(f).replace('.raw', '.bin'))) })
  })
  parentPort.postMessage('ready')
}
