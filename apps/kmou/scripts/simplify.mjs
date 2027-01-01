// 삼각형을 줄인다(meshoptimizer). 파이썬이 파일로 주고받는다.
// 실행: node scripts/simplify.mjs <들어올 파일> <나갈 파일>
// 들어올 파일: 일마다 [정점 수, 색인 수, 목표 색인 수] u32 x3, 자리 f32 x3, 법선 f32 x3, 색인 u32
// 나갈 파일: 일마다 [색인 수] u32, 색인 u32
import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptSimplifier } from 'meshoptimizer'

await MeshoptSimplifier.ready
const [src, dst] = process.argv.slice(2)
const buf = readFileSync(src)
const all = new Uint8Array(buf).buffer
const out = []
let at = 0
while (at < all.byteLength) {
  const [nv, ni, target] = new Uint32Array(all, at, 3)
  at += 12
  const pos = new Float32Array(all, at, nv * 3)
  at += nv * 12
  const nrm = new Float32Array(all, at, nv * 3)
  at += nv * 12
  const idx = new Uint32Array(all, at, ni)
  at += ni * 4
  // 법선의 무게를 낮게 준다. 옷 주름보다 몸의 윤곽이 먼저 남아야 한다
  const [small] = target < ni ? MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, nrm, 3, [0.35, 0.35, 0.35], null, target, 0.2, []) : [idx]
  out.push(Buffer.from(Uint32Array.of(small.length).buffer), Buffer.from(Uint32Array.from(small).buffer))
}
writeFileSync(dst, Buffer.concat(out))
