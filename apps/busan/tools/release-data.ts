import { createHash } from 'node:crypto'
import { constants, cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url))

/** 배포물에 넣을 파일인가. _v2는 시험용 덮개다. path는 public에서 본 길 */
export const shipped = (path: string) => !path.split(/[\\/]/).some((p) => p === '_v2' || p.startsWith('.'))

/** views.json에서 작업용 기록을 뺀다: 견주던 렌더의 길(ref)과 그 화각의 작업용 제목. 화면에는 placeText의 이름이 나온다 */
export const publicViews = (rows: Record<string, unknown>[]) =>
  rows.map((row) => {
    const { ref, ...rest } = row
    return ref ? { ...rest, name: '' } : row
  })

/** 자료 전체의 지문. 주소 끝에 붙여, 새로 올린 뒤에 브라우저에 남은 옛 자료와 섞이지 않게 한다 */
export const dataVersion = (root = join(PUBLIC, 'data')) => {
  const hash = createHash('sha256')
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)))
    .filter(shipped)
    .sort()
  for (const f of files) hash.update(f).update(readFileSync(join(root, f)))
  return hash.digest('hex').slice(0, 10)
}

const notices = () =>
  [
    ['three.js', 'node_modules/three/LICENSE'],
    ['meshoptimizer', 'node_modules/meshoptimizer/LICENSE.md'],
  ]
    .map(([name, path]) => `${name}\n\n${readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8').trim()}\n`)
    .join('\n----------------------------------------\n\n')

/** public을 배포물로 옮긴다. vite가 통째로 베끼는 대신 작업용 덮개와 기록을 뺀다(build.copyPublicDir를 끄고 쓴다) */
export const releaseData = (): Plugin => {
  let out = ''
  return {
    name: 'release-data',
    apply: 'build',
    configResolved: (c) => void (out = c.build.outDir.startsWith(sep) ? c.build.outDir : join(c.root, c.build.outDir)),
    closeBundle() {
      cpSync(PUBLIC, out, { recursive: true, dereference: true, mode: constants.COPYFILE_FICLONE, filter: (p) => shipped(relative(PUBLIC, p)) })
      const views = join(out, 'data/views.json')
      const rows = publicViews(JSON.parse(readFileSync(views, 'utf8')) as Record<string, unknown>[])
      rmSync(views)
      writeFileSync(views, JSON.stringify(rows))
      writeFileSync(join(out, 'licenses.txt'), notices())
    },
  }
}
