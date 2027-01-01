// 덮개 폴더의 목록(overlay.json)을 만든다. 실행: node tools/overlay.mjs <폴더>   (폴더는 public/data 아래의 이름, 예: _v2/form)
// 그 폴더 안의 파일을 public/data와 같은 상대 경로로 두면(예: _v2/form/tiles/x09_y16_a.bin) 주소의 ?overlay=_v2/form 이 그것을 대신 받는다.
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const data = resolve(dirname(fileURLToPath(import.meta.url)), '../public/data')
const root = join(data, process.argv[2])
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))
const files = walk(root)
  .map((f) => relative(root, f).split('\\').join('/'))
  .filter((f) => f !== 'overlay.json' && !f.startsWith('.'))
writeFileSync(join(root, 'overlay.json'), JSON.stringify({ files }))
console.log(process.argv[2], files.length, '개')
