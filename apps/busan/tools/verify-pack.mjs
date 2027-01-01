// .bin을 풀어 raw와 삼각형 집합(모든 정점 흐름 포함)이 같은지 확인한다. 실행: node web/tools/verify-pack.mjs tiles x13_y13
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { MeshoptDecoder } from 'meshoptimizer'

await MeshoptDecoder.ready
const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bytes = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, f32: 4 }
const [dir, filter = ''] = process.argv.slice(2)

function open(buf) {
  const h = buf.readUInt32LE(4)
  const head = JSON.parse(buf.subarray(8, 8 + h).toString())
  const get = Object.fromEntries(
    head.sections.map((s) => {
      const src = buf.subarray(8 + h + s.off, 8 + h + s.off + s.len)
      const size = s.comps * bytes[s.type]
      if (!s.enc || s.enc === 'raw') return [s.name, { ...s, size, data: Uint8Array.from(src.subarray(0, s.count * size)) }]
      const out = new Uint8Array(s.count * size)
      if (s.enc === 'mv') MeshoptDecoder.decodeVertexBuffer(out, s.count, size, src)
      else MeshoptDecoder.decodeIndexBuffer(out, s.count, size, src)
      return [s.name, { ...s, size, data: out }]
    }),
  )
  return { head, get }
}

/** 묶음마다 삼각형(시작 꼭짓점은 달라도 됨)의 해시를 정렬해 합친다. */
function digest({ head, get }, p) {
  const ix = get[`${p}_idx`]
  const idx = ix.size === 2 ? new Uint16Array(ix.data.buffer) : new Uint32Array(ix.data.buffer)
  const st = Object.values(get).filter((s) => s.name.startsWith(p + '_') && s.name !== `${p}_idx`)
  const key = (v) => st.map((s) => Buffer.from(s.data.buffer, v * s.size, s.size).toString('latin1')).join('|')
  return (head[`${p}_groups`] ?? [{ start: 0, count: idx.length }])
    .map((g) => {
      const t = []
      for (let i = g.start; i < g.start + g.count; i += 3) {
        const k = [key(idx[i]), key(idx[i + 1]), key(idx[i + 2])]
        const m = k.indexOf([...k].sort()[0])
        t.push(k[m] + '#' + k[(m + 1) % 3] + '#' + k[(m + 2) % 3])
      }
      return createHash('md5').update(t.sort().join('\n'), 'latin1').digest('hex')
    })
    .join()
}

let bad = 0
const rawRoot = process.env.BUSAN_RAW ?? join(web, '../data/work/web/raw')
const outRoot = process.env.BUSAN_PUB ?? join(web, 'public/data')
for (const f of readdirSync(join(outRoot, dir)).filter((f) => f.startsWith(filter) && f.endsWith('.bin'))) {
  const a = open(readFileSync(join(rawRoot, dir, f.replace('.bin', '.raw'))))
  const b = open(gunzipSync(readFileSync(join(outRoot, dir, f))))
  for (const s of a.head.sections.filter((s) => s.kind === 'index')) {
    const p = s.name.split('_')[0]
    const same = digest(a, p) === digest(b, p)
    if (!same) bad++
    console.log(f, p, s.count / 3, '삼각형', same ? '같음' : '다름!')
  }
  for (const s of a.head.sections.filter((s) => /^[lp]_/.test(s.name)))
    if (Buffer.compare(Buffer.from(a.get[s.name].data), Buffer.from(b.get[s.name].data))) (bad++, console.log(f, s.name, '다름!'))
}
console.log(bad ? `실패 ${bad}` : '모두 같음')
process.exit(bad ? 1 : 0)
