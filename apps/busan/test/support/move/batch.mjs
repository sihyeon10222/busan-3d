// 화면 자리 하나를 쥔 채 여러 도구를 차례로 돌린다. 자리마다 줄을 다시 서지 않는다.
// 실행: node batch.mjs <명령을 한 줄에 하나씩 적은 파일>     (줄의 > 뒤는 기록 파일)
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { takeSlot } from '../slot.mjs'

const free = await takeSlot()
// slot.mjs는 이 값이 있으면 자리를 더 잡지 않는다
for (const line of readFileSync(process.argv[2], 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))) {
  const t = Date.now()
  spawnSync('sh', ['-c', line], { stdio: 'inherit', env: { ...process.env, BUSAN_HELD: '1' } })
  console.log(((Date.now() - t) / 1000).toFixed(0), '초', line)
}
free()
