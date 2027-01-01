// device 조사용 공통 도구. web/test/support의 도구를 본떴다(자리 잡기는 slot.mjs 그대로).
import { mkdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from '../slot.mjs'

export { chromium, takeSlot }
/** 이 작업 공간(web 또는 web-<갈래>). 자료는 링크로 함께 보므로 파일 크기도 여기서 읽는다 */
export const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
export const ROOT = resolve(WEB, '..')
export const SHOTS = join(ROOT, 'data/work/web/shots')
/** 기록을 두는 곳. 고치기 전(BUSAN_RUN=base)과 뒤를 가른다 */
export const WORK = join(ROOT, 'data/work/web/v2/device2', process.env.BUSAN_RUN ?? 'run')
export const URL0 = `http://127.0.0.1:${process.env.BUSAN_PORT ?? 5178}/`
mkdirSync(SHOTS, { recursive: true })
mkdirSync(WORK, { recursive: true })

export const ARGS = ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--force-color-profile=srgb']
export const launch = (extra = []) => chromium.launch({ channel: 'chrome', headless: true, args: [...ARGS, ...extra] })

export const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)

/** 콘솔 오류와 경고를 모은다. */
export const collect = (page) => {
  const log = []
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.push(`${m.type()}: ${m.text().slice(0, 700)}`))
  page.on('pageerror', (e) => log.push('pageerror: ' + String(e).slice(0, 900)))
  return log
}

/** 같은 줄을 세어 묶는다. */
export const tally = (log) => {
  const m = new Map()
  for (const l of log) m.set(l, (m.get(l) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${n}x ${l}`)
}

/** 요청별 받은 바이트(전송 크기)를 CDP로 모은다. 워커의 요청도 잡히도록 자동 연결을 켠다. */
export const trackNetwork = async (page) => {
  const client = await page.context().newCDPSession(page)
  const rows = new Map()
  const listen = (c) => {
    c.on('Network.responseReceived', (e) => rows.set(e.requestId, { url: e.response.url, type: e.type, encoded: 0, decoded: 0 }))
    c.on('Network.dataReceived', (e) => {
      const r = rows.get(e.requestId)
      if (r) r.decoded += e.dataLength
    })
    c.on('Network.loadingFinished', (e) => {
      const r = rows.get(e.requestId)
      if (r) r.encoded = e.encodedDataLength
    })
  }
  listen(client)
  await client.send('Network.enable')
  page.on('worker', () => {})
  return { rows, client }
}

export const fileSize = (p) => {
  try {
    return statSync(p).size
  } catch {
    return 0
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** opened(안개가 걷힘) 또는 ready(freeze)가 될 때까지 기다린다. */
export const waitOpened = (page, timeout = 90000) =>
  page
    .waitForFunction(() => window.__busan?.opened && window.__busan?.ready, null, { timeout, polling: 200 })
    .then(
      () => true,
      () => false,
    )
export const waitReady = (page, timeout = 90000) =>
  page
    .waitForFunction(() => window.__busan?.ready, null, { timeout, polling: 200 })
    .then(
      () => true,
      () => false,
    )

// ---------- 프로세스 메모리(macOS footprint) ----------
import { execFileSync } from 'node:child_process'
export const MARK = `--busan-device-probe=${process.pid}`
const toMB = (s) => {
  const m = /Footprint:\s+([\d.]+)\s+(KB|MB|GB)/.exec(s)
  return m ? Math.round(Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]]) : null
}
/** 이 스크립트가 띄운 크롬의 GPU 프로세스와 가장 큰 렌더러 프로세스의 물리 메모리(MB). launch([MARK])로 띄웠을 때만 된다. */
export const footprints = () => {
  try {
    const ps = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { maxBuffer: 1 << 26 })
      .toString()
      .split('\n')
    const rows = ps
      .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
      .filter(Boolean)
      .map((m) => ({ pid: m[1], ppid: m[2], cmd: m[3] }))
    const main = rows.find((r) => r.cmd.includes(MARK) && !r.cmd.includes('--type='))
    if (!main) return null
    const kids = rows.filter((r) => r.ppid === main.pid)
    const fp = (r) => {
      try {
        return toMB(execFileSync('footprint', [r.pid], { maxBuffer: 1 << 24 }).toString())
      } catch {
        return null
      }
    }
    const gpu = kids.filter((r) => r.cmd.includes('--type=gpu-process')).map(fp)
    const ren = kids
      .filter((r) => r.cmd.includes('--type=renderer'))
      .map(fp)
      .filter((x) => x !== null)
    return { gpuProc: gpu[0] ?? null, renderer: ren.length ? Math.max(...ren) : null, main: fp(main) }
  } catch (e) {
    return { error: String(e).slice(0, 200) }
  }
}
