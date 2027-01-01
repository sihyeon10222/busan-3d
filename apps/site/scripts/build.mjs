// 첫 화면과 releases의 앱들을 dist에 모은다. 실행: npm run build [-- --trial]   (--trial = 검색에 걸리지 않게)
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APPS, FINGERPRINTED, root } from './apps.mjs'

const dist = join(root, 'dist')
rmSync(dist, { recursive: true, force: true })
cpSync(join(root, 'public'), dist, { recursive: true })
const apps = APPS.filter((a) => existsSync(join(root, 'releases', a)))
// 앱의 _headers는 맨 위에 놓일 때의 주소라 여기서는 맞지 않는다
for (const a of apps) cpSync(join(root, 'releases', a), join(dist, a), { recursive: true, filter: (p) => !p.endsWith('_headers') })

// 모은 앱은 첫 화면에서 열고, 없는 앱은 "준비 중"으로 남긴다
const page = join(dist, 'index.html')
writeFileSync(
  page,
  apps.reduce((html, a) => {
    if (!html.includes(`<a class="place ${a}">`)) throw new Error(`첫 화면에 ${a} 칸이 없다`)
    return html.replace(`<a class="place ${a}">`, `<a class="place ${a}" href="./${a}/">`)
  }, readFileSync(page, 'utf8')),
)

// 앱이 자료를 부르는 주소에는 내용의 지문(?v=)이 붙으면 오래 두어도 옛것과 섞이지 않는다. 붙지 않는 앱(FINGERPRINTED에 없는 것)의 자료는 한 시간마다 다시 묻는다
const rules = [
  ['/*', 'X-Content-Type-Options: nosniff', ...(process.argv.includes('--trial') ? ['X-Robots-Tag: noindex'] : [])],
  ['/images/*', 'Cache-Control: public, max-age=86400'],
  ...apps.flatMap((a) => [
    [`/${a}/assets/*`, 'Cache-Control: public, max-age=31536000, immutable'],
    [`/${a}/data/*`, `Cache-Control: public, ${FINGERPRINTED.includes(a) ? 'max-age=31536000, immutable' : 'max-age=3600, stale-while-revalidate=86400'}`],
  ]),
]
writeFileSync(join(dist, '_headers'), rules.map(([path, ...lines]) => [path, ...lines.map((l) => `  ${l}`)].join('\n')).join('\n') + '\n')
console.log(`dist <- 첫 화면, ${apps.join(', ')}`)
