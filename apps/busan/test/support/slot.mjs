// 이 컴퓨터에서 동시에 띄우는 도시 화면의 수를 묶는다. 한 장이 GPU 메모리를 1.0~1.6GB 쓰므로 여럿이 한꺼번에 띄우면 장치를 잃는다.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../data/work/web/slots')
const COUNT = 4
const mine = new Set()
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const release = (d) => {
  rmSync(d, { recursive: true, force: true })
  mine.delete(d)
}
process.on('exit', () => [...mine].forEach(release))
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1))

const tryTake = (d) => {
  try {
    mkdirSync(d)
    writeFileSync(join(d, 'pid'), String(process.pid))
    mine.add(d)
    return true
  } catch {
    try {
      const pid = Number(readFileSync(join(d, 'pid'), 'utf8'))
      if (pid && !alive(pid)) rmSync(d, { recursive: true, force: true })
    } catch {
      // 방금 만들어져 아직 번호를 적기 전이다
    }
    return false
  }
}
const wait = () => new Promise((r) => setTimeout(r, 150 + Math.random() * 250))

/**
 * 빈자리가 날 때까지 기다렸다가 돌려주는 함수를 준다. alone = 속도를 잴 때처럼 모든 자리를 혼자 쓴다.
 * 혼자 쓰려는 둘이 반씩 잡고 서로 기다리지 않게, 줄 서는 자리(alone)를 먼저 잡고 나머지가 비기를 기다린다.
 */
export const takeSlot = async (alone = false) => {
  // 자리를 쥔 도구(move/batch.mjs)가 부른 도구는 그 자리에서 돈다. 하나 더 잡으려 하면 혼자 쓰려는 쪽과 서로 기다린다
  if (process.env.BUSAN_HELD && !alone) return () => {}
  mkdirSync(dir, { recursive: true })
  const gate = join(dir, 'alone')
  const got = []
  if (alone) {
    while (!tryTake(gate)) await wait()
    got.push(gate)
  }
  const all = Array.from({ length: COUNT }, (_, i) => join(dir, String(i)))
  for (;;) {
    // 누가 혼자 쓰려고 기다리면 새로 들어가지 않는다
    if (!alone && existsSync(gate)) {
      if (!tryTake(gate)) {
        await wait()
        continue
      }
      release(gate)
    }
    for (const d of all)
      if (!got.includes(d) && tryTake(d)) {
        got.push(d)
        if (!alone) return () => got.forEach(release)
      }
    if (got.length === COUNT + 1) return () => got.forEach(release)
    await wait()
  }
}
