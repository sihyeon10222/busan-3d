// 올리기 전에 dist를 본다: Cloudflare의 한도, 첫 화면의 링크, 새면 안 되는 것. 실행: npm test
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { root } from './apps.mjs'

const dist = join(root, 'dist')
const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
const sizes = files.map((f) => statSync(f).size)
const MB = 2 ** 20
const fails = []
const check = (ok, what) => (console.log(ok ? '통과' : '실패', what), ok || fails.push(what))

check(files.length <= 20000, `파일 ${files.length}개(무료 한도 20,000개)`)
check(Math.max(...sizes) <= 25 * MB, `가장 큰 파일 ${(Math.max(...sizes) / MB).toFixed(1)}MB(한도 25MB), 모두 ${(sizes.reduce((a, b) => a + b) / MB).toFixed(0)}MB`)

const html = readFileSync(join(dist, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')
const links = [...html.matchAll(/(?:href|src)="\.\/([^"]*)"/g)].map((m) => m[1])
for (const l of links) check(existsSync(join(dist, l.endsWith('/') ? `${l}index.html` : l)), `첫 화면의 링크 ./${l}`)
const front = files.filter((f) => !/^(kmou|busan)\//.test(relative(dist, f))).reduce((a, f) => a + statSync(f).size, 0)
check(front < 500_000, `첫 화면 ${(front / 1000).toFixed(0)}kB(500kB 아래)`)

const stray = files.filter((f) => /(^|\/)(\.env|\.git|\.DS_Store|_v2)|\.(map|py|raw|blend)$/.test(relative(dist, f)))
check(!stray.length, `작업용 파일이 없다 ${stray.slice(0, 5).map((f) => relative(dist, f))}`)
// 내 컴퓨터의 경로, 이메일, 열쇠. 라이선스 문서의 이메일은 원저자의 것이다
const secret = /\/Users\/[a-z]+\/|[\w.+-]+@(gmail|naver|daum|kakao)\.com|-----BEGIN [A-Z ]*PRIVATE KEY|gh[pous]_[A-Za-z0-9]{30}|AKIA[A-Z0-9]{16}/
const leaks = files.filter((f) => !/(webp|png|jpg)$/.test(f) && secret.test(readFileSync(f, 'latin1')))
check(!leaks.length, `경로, 이메일, 열쇠가 없다 ${leaks.slice(0, 5).map((f) => relative(dist, f))}`)

const buildings = join(dist, 'kmou/data/osm/buildings.json')
if (existsSync(buildings)) check(!/소아과|블루핸즈|빌딩|\(주\)/.test(readFileSync(buildings, 'utf8') + readFileSync(join(dist, 'kmou/data/osm/points.json'), 'utf8')), '해양대의 내려받기 자료에 개인 상호가 없다')

// 책임을 더는 문구는 화면에 두지 않는다(사용자가 정함)
const excuse = /비공식|추정(?:입|이|일|으로|치|됩|`|'|")|실제와 (?:는 )?다[르를]|공식 서비스|운영하는 서비스는 아|참고용|책임지지/
const screens = files.filter((f) => /\.(js|html)$/.test(f)).flatMap((f) => (readFileSync(f, 'utf8').match(excuse) ? [`${relative(dist, f)}: ${readFileSync(f, 'utf8').match(excuse)[0]}`] : []))
check(!screens.length, `면책 문구가 없다 ${screens.join(', ')}`)
if (fails.length) process.exit(1)
