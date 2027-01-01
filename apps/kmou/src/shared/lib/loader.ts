import type { Container } from './container'
import type { DecodeRequest } from './decode.worker'
import { dataUrl } from './env'
import { receive } from './receive'

export interface Pixels {
  width: number
  height: number
  pixels: Uint8ClampedArray
}

type Job = { req: Omit<DecodeRequest, 'id'>; done: (v: never) => void; fail: (e: Error) => void }

/** 내려받기와 압축 풀기를 워커 여러 개에 나눠 맡긴다. */
class DecodePool {
  private idle: Worker[] = []
  private queue: Job[] = []
  private running = new Map<number, { job: Job; worker: Worker }>()
  private next = 1

  constructor(size: number) {
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e: MessageEvent<{ id: number; error?: string }>) => {
        const r = this.running.get(e.data.id)
        if (!r) return
        this.running.delete(e.data.id)
        this.idle.push(w)
        if (e.data.error) r.job.fail(new Error(e.data.error))
        else r.job.done(e.data as never)
        this.pump()
      }
      this.idle.push(w)
    }
  }

  get pending() {
    return this.queue.length + this.running.size
  }

  run<T>(req: Omit<DecodeRequest, 'id'>): Promise<T> {
    return new Promise<T>((done, fail) => {
      this.queue.push({ req, done: done as (v: never) => void, fail })
      this.pump()
    })
  }

  private pump() {
    while (this.idle.length && this.queue.length) {
      const worker = this.idle.pop()!
      const job = this.queue.shift()!
      const id = this.next++
      this.running.set(id, { job, worker })
      worker.postMessage({ id, ...job.req })
    }
  }
}

const pool = new DecodePool(Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)))

/** once면 실패해도 되풀이하지 않는다. 다가갈 때마다 받는 것(층, 칸)은 부르는 쪽이 쉬었다 다시 부른다 */
export const loadBin = (path: string, once = false) => pool.run<Container>({ url: dataUrl(path), kind: 'bin', once })
export const loadPixels = (path: string, size?: number) => pool.run<Pixels>({ url: dataUrl(path), kind: 'image', size })
/** 처음 여는 데 드는 표들이다. 하나라도 못 받으면 지도가 열리지 않으므로 서버의 일시 오류는 다시 부른다 */
export const loadJson = <T>(path: string) => receive(dataUrl(path), (r) => r.json() as Promise<T>)
export const pendingLoads = () => pool.pending
