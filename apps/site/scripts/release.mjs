// 공개 주소에 올린다. 실행: npm run release [-- <앱> <앱의 폴더>]   앱을 주지 않으면 첫 화면만 새로 올린다
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { APPS, root } from './apps.mjs'

const [name, from] = process.argv.slice(2)
if (name && (!APPS.includes(name) || !from)) throw new Error(`앱의 이름(${APPS.join(', ')})과 폴더를 준다`)
process.chdir(root)

// 한 번에 하나만 올린다. 둘이 겹치면 dist가 섞인다
const lock = join(root, '.release.lock')
const alive = (pid) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
for (let told = false; ; ) {
  try {
    mkdirSync(lock)
    writeFileSync(join(lock, 'pid'), String(process.pid))
    break
  } catch {
    const pid = existsSync(join(lock, 'pid')) ? Number(readFileSync(join(lock, 'pid'), 'utf8')) : 0
    if (pid && !alive(pid)) rmSync(lock, { recursive: true, force: true })
    else if (!told) told = !console.log('다른 세션이 올리는 중이라 기다린다')
    await sleep(2000)
  }
}
process.on('exit', () => rmSync(lock, { recursive: true, force: true }))
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1))

const run = (cmd, args, options = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...options })
const now = join(root, 'releases', name ?? '')
const old = `${now}.old`
if (name) {
  rmSync(old, { recursive: true, force: true })
  if (existsSync(now)) renameSync(now, old)
}
let url
try {
  if (name) run('node', ['scripts/take.mjs', name, from])
  run('node', ['scripts/build.mjs'])
  run('node', ['scripts/check.mjs'])
  const out = run('npx', ['wrangler', 'deploy', '--env='], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1e9 })
  url = out.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0]
  console.log(out.slice(-900))
  if (!url) throw new Error('올린 주소를 찾지 못했다')
} catch (e) {
  if (name) {
    rmSync(now, { recursive: true, force: true })
    if (existsSync(old)) renameSync(old, now)
  }
  throw e
}
rmSync(old, { recursive: true, force: true })

// 퍼지는 데 몇 초 걸린다
let fails = 0
for (const a of ['', ...APPS.filter((a) => existsSync(join(root, 'releases', a))).map((a) => `${a}/`)]) {
  let status = 0
  for (let i = 0; i < 15 && status !== 200; i++) {
    if (i) await sleep(3000)
    status = await fetch(`${url}/${a}`).then((r) => r.status, () => 0)
  }
  console.log(status === 200 ? '열림' : `열리지 않음(${status})`, `${url}/${a}`)
  fails += status !== 200
}
// 첫 화면이 열려도 큰 코드 파일은 30초쯤 500을 준 적이 있다. 모두 열릴 때까지 부른다
const code = APPS.flatMap((a) => {
  const dir = join(root, 'dist', a, 'assets')
  return existsSync(dir) ? readdirSync(dir).map((f) => `${a}/assets/${f}`) : []
})
const load = (f) => fetch(`${url}/${f}`, { signal: AbortSignal.timeout(20_000) }).then(async (r) => (await r.arrayBuffer(), r.ok), () => false)
let left = code
for (let i = 0; i < 12 && left.length; i++) {
  if (i) await sleep(3000)
  const ok = await Promise.all(left.map(load))
  left = left.filter((_, k) => !ok[k])
}
console.log(left.length ? `열리지 않는 코드 ${left.join(', ')}` : `코드 ${code.length}개가 모두 열림`)
fails += left.length
process.exit(fails ? 1 : 0)
