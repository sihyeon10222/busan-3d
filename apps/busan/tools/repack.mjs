// 이미 있는 전역 묶음을 값은 그대로 두고 더 잘 줄어드는 꼴로 다시 묶는다(무손실). 첫 화면 전에 받는 큰 두 파일이다.
//   global/look.bin   하늘 그림(반정밀 실수 넷)을 정점처럼 묶는다(meshopt). 2.7MB -> 0.7MB
//   global/shade.bin  지형 높이의 이웃 차를 가로 한 방향이 아니라 왼쪽·위·왼쪽 위로 어림한 평면에서 잰다(head.ground.delta = 'plane'). 2.6MB -> 1.5MB
//   zones/<구역>/light.bin  휴대폰 단계가 쓰는 판을 small/2에 하나 더 만든다. 가로세로 칸을 둘씩 평균한다(앱의 shared/lib/shrink-layers.ts와 같은 셈)
//                           목록(small/index.json)에는 뒤이어 도는 small-data.py가 올린다
//   global/atlas.bin  휴대폰 기본 단계가 쓰는 판을 small/2에 만든다. 층마다 2x2 화소를 평균하고 그 단계가 읽지 않는 실내 층을 뺀다. 풀린 크기 103MB -> 19MB
// 실행: node tools/repack.mjs   읽는 곳: BUSAN_DATA(기본 public/data). 쓰는 곳: BUSAN_PUB(기본 public/data/_v2/device2) 아래 같은 경로.
// 이미 다시 묶은 파일이면 건너뛴다. bake_global.py나 bake_light.py로 다시 구웠으면 pack.mjs 뒤에 한 번 더 돌린다.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATA = process.env.BUSAN_DATA ?? join(web, 'public/data')
const OUT = process.env.BUSAN_PUB ?? join(web, 'public/data/_v2/device2')
const bytes = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, f32: 4 }

const read = (path) => {
  const raw = gunzipSync(readFileSync(join(DATA, path)))
  const n = raw.readUInt32LE(4)
  const head = JSON.parse(raw.subarray(8, 8 + n).toString())
  return { head, parts: head.sections.map((s) => new Uint8Array(raw.subarray(8 + n + s.off, 8 + n + s.off + s.len))) }
}

const write = (path, { head, parts }, as = path) => {
  let off = 0
  head.sections.forEach((s, i) => {
    s.off = off
    s.len = parts[i].length
    off += Math.ceil(s.len / 4) * 4
  })
  let h = Buffer.from(JSON.stringify(head))
  h = Buffer.concat([h, Buffer.alloc((4 - (h.length % 4)) % 4, 32)])
  const all = Buffer.alloc(8 + h.length + off)
  all.write('B3D1', 0, 'latin1')
  all.writeUInt32LE(h.length, 4)
  h.copy(all, 8)
  head.sections.forEach((s, i) => all.set(parts[i], 8 + h.length + s.off))
  const out = join(OUT, as)
  mkdirSync(dirname(out), { recursive: true })
  const gz = gzipSync(all, { level: 9 })
  writeFileSync(out, gz)
  console.log(path, (readFileSync(join(DATA, path)).length / 1e6).toFixed(2), '->', (gz.length / 1e6).toFixed(2), 'MB')
}

await MeshoptEncoder.ready

const look = read('global/look.bin')
if (look.head.sections.every((s) => (s.enc ?? 'raw') === 'raw')) {
  look.parts = look.head.sections.map((s, i) => {
    const size = s.comps * bytes[s.type]
    if (size % 4) return look.parts[i]
    s.enc = 'mv'
    return MeshoptEncoder.encodeVertexBuffer(look.parts[i], s.count, size)
  })
  write('global/look.bin', look)
} else console.log('global/look.bin은 이미 다시 묶은 것')

const shade = read('global/shade.bin')
if (shade.head.ground.delta !== 'plane') {
  const n = shade.head.ground.size
  const a = shade.parts[shade.head.sections.findIndex((s) => s.name === 'ground')]
  const z = new Uint16Array(n * n)
  for (let y = 0, i = 0; y < n; y++) for (let x = 0, v = 0; x < n; x++, i++) z[i] = v = (v + (a[i] | (a[n * n + i] << 8))) & 65535
  // 앱의 load-city.ts의 terrainTexture가 거꾸로 푼다. 음수가 큰 수가 되지 않게 부호를 끝자리에 둔다
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const guess = (x ? z[i - 1] : 0) + (y ? z[i - n] : 0) - (x && y ? z[i - n - 1] : 0)
      const d = ((z[i] - guess) << 16) >> 16
      const code = ((d << 1) ^ (d >> 15)) & 65535
      a[i] = code & 255
      a[n * n + i] = code >> 8
    }
  shade.head.ground.delta = 'plane'
  write('global/shade.bin', shade)
} else console.log('global/shade.bin은 이미 다시 묶은 것')

await MeshoptDecoder.ready
const HALF = 2
// 통합 굽기는 일부 폴더만 합쳐 넘긴다. 구역이 없으면 건너뛰고, 앱은 본래 부피를 받아 줄인다
for (const zone of existsSync(join(DATA, 'zones')) ? readdirSync(join(DATA, 'zones')) : []) {
  const path = `zones/${zone}/light.bin`
  if (!existsSync(join(DATA, path))) continue
  const { head, parts } = read(path)
  const [nx, ny, nz] = head.size
  const [w, h] = [Math.floor(nx / HALF), Math.floor(ny / HALF)]
  const small = head.sections.map((s, i) => {
    const full = new Uint8Array(s.count * 4)
    if (s.enc === 'mv') MeshoptDecoder.decodeVertexBuffer(full, s.count, 4, parts[i])
    else full.set(parts[i])
    const out = new Uint8Array(w * h * nz * 4)
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w * 4; x++) {
          const at = ((z * ny + y * HALF) * nx + (x >> 2) * HALF) * 4 + (x & 3)
          out[(z * h + y) * w * 4 + x] = Math.round((full[at] + full[at + 4] + full[at + nx * 4] + full[at + nx * 4 + 4]) / 4)
        }
    Object.assign(s, { count: w * h * nz, enc: 'mv' })
    return MeshoptEncoder.encodeVertexBuffer(out, s.count, 4)
  })
  // shrunk는 가로세로를 이미 나눈 수다. size와 cell은 줄인 것을 적는다
  Object.assign(head, { size: [w, h, nz], cell: head.cell * HALF, shrunk: HALF })
  write(path, { head, parts: small }, `small/${HALF}/${path}`)
}

// 앱이 받은 뒤에 줄이면 아이폰에서 여는 순간의 메모리가 300MB 넘게 더 든다
if (existsSync(join(DATA, 'global/atlas.bin'))) {
  const path = 'global/atlas.bin'
  const { head, parts } = read(path)
  const n = head.size
  const layers = head.rooms?.first ?? head.layers
  const m = n / HALF
  const small = head.sections.map((s, i) => {
    if ((s.enc ?? 'raw') !== 'raw' || s.comps !== 4 || s.count !== n * n * head.layers) throw new Error(`${path}의 꼴이 다르다: ${s.name}`)
    const a = parts[i]
    const out = new Uint8Array(m * m * 4 * layers)
    for (let l = 0; l < layers; l++)
      for (let y = 0; y < m; y++)
        for (let x = 0; x < m * 4; x++) {
          const at = ((l * n + y * HALF) * n + (x >> 2) * HALF) * 4 + (x & 3)
          out[(l * m + y) * m * 4 + x] = Math.round((a[at] + a[at + 4] + a[at + n * 4] + a[at + n * 4 + 4]) / 4)
        }
    s.count = m * m * layers
    return out
  })
  delete head.rooms
  Object.assign(head, { size: m, layers, shrunk: HALF })
  write(path, { head, parts: small }, `small/${HALF}/${path}`)
}
