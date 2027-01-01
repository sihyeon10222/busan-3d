// 화각 여럿을 작은 모음판 한 장으로 만든다(칸마다 왼쪽 웹, 오른쪽 원본). 실행: node test/support/sheet.mjs <이름> <화각,...> [칸수]
// 앞서 shot.mjs --out <이름> --ref로 찍은 _cmp 그림을 읽는다
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const shots = resolve(dirname(fileURLToPath(import.meta.url)), '../../../data/work/web/shots')
const [name, list, cols = '3'] = process.argv.slice(2)
const files = list
  .split(',')
  .map((v) => ['_cmp.png', '.png'].map((e) => join(shots, `${name}_${v}${e}`)).find(existsSync))
  .filter(Boolean)
const n = Number(cols)
const W = Math.floor(2400 / n)
const cells = files.map(
  (_, i) => `[${i}]scale=${W}:${Math.round(W * 0.3)}:force_original_aspect_ratio=decrease,pad=${W}:${Math.round(W * 0.3)}:0:0:black[c${i}]`,
)
const at = files.map((_, i) => `${(i % n) * W}_${Math.floor(i / n) * Math.round(W * 0.3)}`).join('|')
const out = join(shots, `${name}_sheet.png`)
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  ...files.flatMap((f) => ['-i', f]),
  '-filter_complex',
  `${cells.join(';')};${files.map((_, i) => `[c${i}]`).join('')}xstack=inputs=${files.length}:layout=${at}:fill=black`,
  '-frames:v',
  '1',
  out,
])
console.log(out)
