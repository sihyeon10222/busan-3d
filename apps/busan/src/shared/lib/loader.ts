import type { BlockFormat, BlockImage } from './block-encode'
import type { Container } from './container'
import type { DecodeRequest } from './decode.worker'
import { device, shrinkOf } from './device'
import { dataUrl } from './env'
import { LinkSpeed } from './link-speed'
import { receive } from './receive'

export interface Pixels {
  width: number
  height: number
  pixels: Uint8ClampedArray
}

type Job = { req: Omit<DecodeRequest, 'id'>; first: boolean; done: (v: never) => void; fail: (e: Error) => void }

/** 이보다 느린 통신(초당 MB)에서는 도착할 자리에 꼭 있어야 할 것부터 받는다. 48Mbps다 */
const SLOW_LINK = 6

/** 워커 하나가 겹쳐 받는 파일 수. 답을 기다리는 동안 다음 것을 부른다. 푸는 일은 하나씩 한다(decode.worker.ts) */
const OVERLAP = 2

/** 지금 부르는 요청을 줄 앞에 세울지(urgently) */
let rush = false

/** 내려받기와 압축 풀기를 워커 여러 개에 나눠 맡긴다. */
class DecodePool {
  private workers: Worker[] = []
  /** 일을 더 맡을 수 있는 자리. 워커 하나가 OVERLAP번 들어 있다 */
  private idle: Worker[] = []
  private queue: Job[] = []
  private running = new Map<number, { job: Job; worker: Worker }>()
  private next = 1
  readonly speed = new LinkSpeed()

  constructor(size: number) {
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e: MessageEvent<{ id: number; error?: string; wire?: number }>) => {
        const r = this.running.get(e.data.id)
        if (!r) return
        this.running.delete(e.data.id)
        this.idle.push(w)
        // 이미 쥐고 있던 것을 푸는 일은 통신이 아니다. 시간만 더하면 빠른 통신을 느리다고 본다
        if (!r.job.req.bytes) this.speed.end(e.data.wire ?? 0, performance.now(), this.receiving)
        if (e.data.error) r.job.fail(new Error(e.data.error))
        else r.job.done(e.data as never)
        this.pump()
      }
      this.workers.push(w)
    }
    // 워커마다 하나씩 다 맡긴 뒤에야 둘째 것을 겹친다(뒤에서부터 꺼낸다)
    for (let k = 0; k < OVERLAP; k++) this.idle.push(...this.workers)
  }

  /** 통신으로 받는 것이 남았는지 */
  private get receiving() {
    return this.queue.some((j) => !j.req.bytes) || [...this.running.values()].some((r) => !r.job.req.bytes)
  }

  get pending() {
    return this.queue.length + this.running.size
  }

  run<T>(req: Omit<DecodeRequest, 'id'>): Promise<T> {
    if (!req.bytes) this.speed.begin(performance.now())
    return new Promise<T>((done, fail) => {
      const job = { req, first: rush, done: done as (v: never) => void, fail }
      if (rush) this.queue.unshift(job)
      else this.queue.push(job)
      this.pump()
    })
  }

  private pump() {
    while (this.idle.length && this.queue.length) {
      // 느린 통신에서는 먼저 받을 것이 다 올 때까지 나머지를 시작하지 않는다. 나눠 쓰면 먼저 받는 뜻이 없다
      if (!this.queue[0].first && this.speed.rate < SLOW_LINK && [...this.running.values()].some((r) => r.job.first)) return
      const worker = this.idle.pop()!
      const job = this.queue.shift()!
      const id = this.next++
      this.running.set(id, { job, worker })
      worker.postMessage({ id, ...job.req })
    }
  }
}

const pool = new DecodePool(Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)))

/**
 * 미리 구워 둔 작은 판의 목록(small/index.json, tools/small-data.py): 경로 -> 한 변을 나눈 수들.
 * 파일은 `small/<나눈 수>/<같은 경로>`에 있다. 목록이 없으면 본래 파일을 받아 워커에서 줄인다(메모리는 줄고 받는 양은 그대로다).
 */
let small = new Map<string, number[]>()

export const loadSmallIndex = async () => {
  try {
    small = new Map(Object.entries(await receive(dataUrl('small/index.json'), (r) => r.json() as Promise<Record<string, number[]>>)))
  } catch {
    // 목록이 없으면 작은 판 없이 돈다
  }
}

const smallPath = (path: string, k: number) => `small/${k}/${path}`

/** 구워 둔 판 가운데 한 변을 want로 나눈 것보다 크거나 같은, 가장 작은 판의 "나눈 수". 없으면 0 */
const closest = (path: string, want: number) => Math.max(0, ...(small.get(path) ?? []).filter((k) => k <= want))

/** 한 변을 꼭 k로 나눈 판을 구워 두었는지 */
export const hasSmall = (path: string, k: number) => !!small.get(path)?.includes(k)

/** 구워 둔 가장 작은 판의 "나눈 수". 없으면 0 */
export const smallest = (path: string) => Math.max(0, ...(small.get(path) ?? []))

/** 한 변을 want로 나눈 그림을 얻으려면 어느 파일을 받아 얼마나 더 줄일지. */
const imageSource = (path: string, want: number) => {
  const have = closest(path, want)
  return have ? { url: dataUrl(smallPath(path, have)), shrink: want / have } : { url: dataUrl(path), shrink: want }
}

/** 묶음 파일은 받은 뒤에 줄일 수 없으니 구워 둔 판이 있을 때만 작은 것을 받는다. */
const binUrl = (path: string, want = shrinkOf(path)) => {
  const have = closest(path, want)
  return dataUrl(have > 1 ? smallPath(path, have) : path)
}

/**
 * 받는 쪽이 기다리지 않아 없어도 화면이 열리는 그림(숲의 색과 나무 높이 무늬, 밤의 불빛, 구역 둘레의 건물 높이, 길바닥의 무늬와 그림).
 * 첫 화면이 열릴 때까지 미룬다. 기다리는 쪽이 생겨도 영영 멈추지 않게 LATE_MAX 뒤에는 그냥 받는다.
 */
const LATE = /^(vegetation\/(crown|cover)|global\/(tint|lamps|surf|decals)|zones\/tops)\.webp$/
const LATE_MAX = 25_000

/** 풀지 않은 채 쥐고 있는 묶음 파일(keepBin). 푼 것보다 여섯 배쯤 작다 */
const kept = new Map<string, ArrayBuffer>()

/** shrink: 묶음 안의 그림을 이만큼 줄여 쓸 자리면 구워 둔 작은 판을 받는다. 얼마나 줄었는지는 받은 쪽이 머리말에서 읽는다 */
export const loadBin = (path: string, shrink?: number) => pool.run<Container>({ url: binUrl(path, shrink), kind: 'bin', bytes: kept.get(path) })

/**
 * f가 바로 부르는 요청을 줄 앞에 세운다. 구역 하나가 요청 백여 개를 한꺼번에 줄 세우므로, 그 뒤에 선 눈앞의 타일은
 * 느린 통신에서 열 몇 초 뒤에야 온다. f 안에서 기다린(await) 뒤의 요청에는 걸리지 않는다.
 */
export const urgently = <T>(f: () => T): T => {
  rush = true
  try {
    return f()
  } finally {
    rush = false
  }
}

/** 곧 쓸지 모르는 묶음 파일을 받아 풀지 않은 채 쥔다. 뒤의 loadBin은 망을 거치지 않는다. */
export const keepBin = async (path: string) => {
  if (kept.has(path)) return
  kept.set(path, await receive(binUrl(path), (r) => r.arrayBuffer()))
}
export const isKept = (path: string) => kept.has(path)
/** 쥐고 있던 묶음 파일을 놓는다 */
export const dropBin = (path: string) => void kept.delete(path)

/** 쓰는 쪽보다 먼저 부르기 시작한 그림 */
const primed = new Map<string, Promise<Pixels>>()

/** 곧 loadPixels로 부를 그림을 미리 받기 시작한다. 앞의 준비가 끝나기를 기다리는 동안 통신이 노는 것을 막는다. */
export const primePixels = (paths: string[]) => {
  for (const p of paths) {
    const load = loadPixels(p)
    // 받지 못했으면 실제로 부른 쪽이 알게 된다
    load.catch(() => undefined)
    primed.set(p, load)
  }
}

/**
 * 그림을 화소로 받는다. opt가 수면 그 크기의 정사각으로 맞추고(shrink는 그것이 본래 한 변을 나눈 수. 구워 둔 작은 판을 찾는 데 쓴다), 없으면 기기 단계의 규칙(shared/lib/device.ts)대로 한 변을 나눈다.
 * 어느 쪽이든 장치의 그림 한도보다 크면 한도에 맞춰 줄인다. whole을 주면 줄이지 않는다: 그대로 GPU에 올리지 않고
 * 층으로 풀어 쓰는 띠 그림(global/surf.webp, 512 x 12288)은 한도에 맞춰 줄이면 층의 경계가 어긋난다.
 */
export const loadPixels = async (path: string, opt?: number | { shrink?: number; whole?: boolean }, shrink = 1): Promise<Pixels> => {
  const started = opt === undefined && primed.get(path)
  if (started) {
    primed.delete(path)
    return started
  }
  if (late && LATE.test(path)) await Promise.race([new Promise<void>((r) => whenOpen(r)), new Promise((r) => setTimeout(r, LATE_MAX))])
  const max = device.limits.textureSize
  if (typeof opt === 'number') return pool.run<Pixels>({ url: imageSource(path, shrink).url, kind: 'image', size: Math.min(opt, max) })
  if (opt?.whole) return pool.run<Pixels>({ url: dataUrl(path), kind: 'image' })
  return pool.run<Pixels>({ ...imageSource(path, opt?.shrink ?? shrinkOf(path)), kind: 'image', max })
}

/** 그림을 받아 한 변 size로 맞추고 밉까지 블록 압축한다. 압축은 워커가 한다. 1024² 한 장에 밉까지 etc2 0.08초, bc1 0.04초(M4 Pro에서 잰 CPU 시간). */
export const loadBlocks = (path: string, size: number, format: BlockFormat, srgb: boolean, shrink = 1) =>
  pool.run<BlockImage>({ url: imageSource(path, shrink).url, kind: 'image', size, blocks: { format, srgb } })

export const loadJson = <T>(path: string) => receive(dataUrl(path), (r) => r.json() as Promise<T>)
export const pendingLoads = () => pool.pending

export const slowLink = () => pool.speed.rate < SLOW_LINK

// ---------- 첫 화면이 열린 뒤로 미루기 ----------
let opened = false
let late = true
const waiting: (() => void)[] = []

/** 첫 화면이 열린 뒤에 할 일을 맡긴다. 이미 열렸으면 바로 한다. */
export const whenOpen = (f: () => void) => {
  if (opened) f()
  else waiting.push(f)
}

/** 첫 화면이 열렸음을 알린다. 화면을 가리지 않는 도구(고정 모드)는 시작하자마자 부른다. */
export const openLoads = () => {
  opened = true
  for (const f of waiting.splice(0)) f()
}

/** 지금 LATE의 그림이 첫 화면 뒤로 미뤄지는지. 거리나 밤에 열거나 이미 열렸으면 거짓이다 */
export const deferring = () => late && !opened

/** 밤에 열 때처럼 첫 화면부터 모든 그림이 있어야 하면 미루지 않게 한다. */
export const keepLate = (on: boolean) => {
  late = on
}

/** 본래 크기로 바꿔 끼우는 일은 한 번에 하나씩 한다. 한꺼번에 부르면 25MB가 통신과 워커를 차지해 눈앞의 타일이 늦게 또렷해진다 */
let upgrades = Promise.resolve()

const upgradeLater = <T>(path: string, load: () => Promise<T>, upgrade: (v: T) => void) =>
  whenOpen(
    () =>
      void (upgrades = upgrades
        .then(load)
        .then(upgrade)
        .catch((e: unknown) => console.error('본래 크기의 자료를 받지 못함', path, e))),
  )

/**
 * 첫 화면이 열리기 전에는 구워 둔 가장 작은 판을 먼저 주고, 열린 뒤에 이 기기 단계가 쓰는 크기의 것을 받아 upgrade에 넘긴다.
 * 더 작은 판이 없거나 이미 열렸으면 한 번만 준다.
 */
export const loadPixelsFirst = (path: string, upgrade: (p: Pixels) => void) => {
  const least = smallest(path)
  if (opened || least <= shrinkOf(path)) return loadPixels(path)
  upgradeLater(path, () => loadPixels(path), upgrade)
  return pool.run<Pixels>({ url: dataUrl(smallPath(path, least)), kind: 'image', max: device.limits.textureSize })
}

/**
 * 크기가 같아야 하는 그림 묶음(배열 한 장으로 쌓는 것)을 loadPixelsFirst처럼 받는다.
 * 모든 그림에 같은 작은 판이 있을 때만 작은 판으로 먼저 열고, 하나라도 없으면 처음부터 이 기기 단계의 크기로 받는다(크기가 섞이면 쌓을 수 없다).
 */
export const loadPixelsFirstAll = (paths: string[], upgrade: (p: Pixels[]) => void) => {
  const all = () => Promise.all(paths.map((p) => loadPixels(p)))
  const least = Math.min(...paths.map(smallest))
  const shared = paths.every((p) => (small.get(p) ?? []).includes(least) && least > shrinkOf(p))
  if (opened || !shared) return all()
  upgradeLater(paths[0], all, upgrade)
  return Promise.all(paths.map((p) => pool.run<Pixels>({ url: dataUrl(smallPath(p, least)), kind: 'image', max: device.limits.textureSize })))
}

export const loadBinFirst = (path: string, upgrade: (c: Container) => void) => {
  const least = smallest(path)
  if (opened || least <= Math.max(1, closest(path, shrinkOf(path)))) return loadBin(path)
  upgradeLater(path, () => loadBin(path), upgrade)
  return pool.run<Container>({ url: binUrl(path, least), kind: 'bin' })
}
