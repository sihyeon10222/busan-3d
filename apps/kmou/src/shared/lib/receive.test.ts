import { afterEach, describe, expect, it, vi } from 'vitest'
import { receive } from './receive'

const answer = (...list: (number | Error)[]) => {
  const f = vi.fn(async () => {
    const a = list.length > 1 ? list.shift()! : list[0]
    if (a instanceof Error) throw a
    return new Response('ok', { status: a })
  })
  vi.stubGlobal('fetch', f)
  return f
}
const text = (r: Response) => r.text()

describe('receive', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('서버의 일시 오류와 끊긴 연결은 다시 부른다', async () => {
    const f = answer(500, new TypeError('Load failed'), 200)
    expect(await receive('a', text, [1, 1, 1])).toBe('ok')
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('없는 파일은 다시 부르지 않는다', async () => {
    const f = answer(404)
    await expect(receive('a', text, [1, 1])).rejects.toThrow('404 a')
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('정한 만큼 해 보고 안 되면 알린다', async () => {
    const f = answer(503)
    await expect(receive('a', text, [1, 1])).rejects.toThrow('503 a')
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('읽다가 끊겨도 처음부터 다시 받는다', async () => {
    const f = answer(200)
    let n = 0
    expect(await receive('a', async (r) => (n++ ? r.text() : Promise.reject(new TypeError('끊김'))), [1])).toBe('ok')
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('답이 없이 멈춘 연결은 끊고 다시 부른다', async () => {
    let n = 0
    const f = vi.fn((_: string, o: RequestInit) =>
      n++ ? Promise.resolve(new Response('ok')) : new Promise<Response>((_, no) => o.signal!.addEventListener('abort', () => no(o.signal!.reason as Error))),
    )
    vi.stubGlobal('fetch', f)
    expect(await receive('a', text, [1], 20)).toBe('ok')
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('받는 도중에 멈춰도 다시 부르고, 천천히 오는 것은 기다린다', async () => {
    const bytes = new TextEncoder().encode('ok')
    const body = (signal: AbortSignal, gap: number, ends: boolean) =>
      new ReadableStream({
        async start(c) {
          signal.addEventListener('abort', () => c.error(signal.reason))
          for (const b of bytes) {
            await new Promise((r) => setTimeout(r, gap))
            if (!signal.aborted) c.enqueue(new Uint8Array([b]))
          }
          if (ends && !signal.aborted) c.close()
        },
      })
    let n = 0
    const f = vi.fn(async (_: string, o: RequestInit) => new Response(n++ ? body(o.signal!, 60, true) : body(o.signal!, 1, false)))
    vi.stubGlobal('fetch', f)
    expect(await receive('a', text, [1], 100)).toBe('ok')
    expect(f).toHaveBeenCalledTimes(2)
  })
})
