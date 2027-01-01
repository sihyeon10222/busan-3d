// 앱 하나를 만들어 releases/<이름>에 둔다. 올릴 때는 여기 있는 것만 모으므로, 작업하던 다른 앱이 섞이지 않는다.
// 실행: npm run take -- kmou ../kmou
import { execFileSync } from 'node:child_process'
import { cpSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APPS, root } from './apps.mjs'

const [name, from] = process.argv.slice(2)
if (!APPS.includes(name) || !from) throw new Error(`앱의 이름(${APPS.join(', ')})과 폴더를 준다`)
const dir = resolve(from)
const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim()
if (git('status', '--porcelain')) throw new Error(`${dir}에 커밋하지 않은 변경이 있다. 무엇을 올렸는지 알 수 있게 커밋한 것만 가져온다`)
// 원격에 더 새로운 커밋이 있는데 옛것을 올리면 다른 세션이 고친 것이 사라진다
if (git('remote')) {
  git('fetch', '-q', 'origin', 'main')
  if (git('rev-list', '--count', 'HEAD..origin/main') !== '0') throw new Error(`${dir}에 원격 main의 새 커밋이 없다. 먼저 합친다`)
}

execFileSync('npm', ['run', 'build'], { cwd: dir, stdio: 'inherit', env: { ...process.env, VITE_HOME_URL: '../' } })
const out = resolve(root, 'releases', name)
rmSync(out, { recursive: true, force: true })
cpSync(resolve(dir, 'dist'), out, { recursive: true })
writeFileSync(`${out}.json`, JSON.stringify({ commit: git('rev-parse', 'HEAD'), taken: new Date().toISOString() }, null, 2) + '\n')
console.log(`releases/${name} <- ${git('log', '-1', '--oneline')}`)
