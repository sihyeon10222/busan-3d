// 정보 창에서 누구나 받는 자료를 만든다(ODbL). campus/osm에서 이름을 거르고, 함께 싣는 코드의 라이선스 문서를 붙인다.
// 실행: node scripts/public-osm.mjs   (npm run dev와 build가 시작할 때 저절로 돈다)
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanBuildings, cleanPoints } from './lib/public-names.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))
const out = join(root, 'public/data/osm')
mkdirSync(out, { recursive: true })
const write = (name, value) => writeFileSync(join(out, `${name}.json`), JSON.stringify(value))

const facilities = read('campus/inventory.json').facilities
write('buildings', cleanBuildings(read('campus/osm/buildings.json'), facilities))
write('points', cleanPoints(read('campus/osm/points.json')))
for (const name of ['roads', 'landuse', 'coast', 'tags']) copyFileSync(join(root, `campus/osm/${name}.json`), join(out, `${name}.json`))

const notices = [
  ['three.js', 'three/LICENSE'],
  ['meshoptimizer', 'meshoptimizer/LICENSE.md'],
]
writeFileSync(
  join(root, 'public/data/licenses.txt'),
  notices
    .map(([name, file]) => `${name}\n\n${readFileSync(join(root, 'node_modules', file), 'utf8').trim()}\n`)
    .join('\n----------------------------------------\n\n'),
)
