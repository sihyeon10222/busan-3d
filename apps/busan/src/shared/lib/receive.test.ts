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

  it('없는 파일은 브라우저에 남은 답인지 한 번만 새로 묻는다', async () => {
    const f = answer(404)
    await expect(receive('a', text, [1, 1])).rejects.toThrow('404 a')
    expect(f).toHaveBeenCalledTimes(2)
    expect(f).toHaveBeenLastCalledWith('a', expect.objectContaining({ cache: 'reload' }))
  })

  it('남아 있던 404 뒤에 파일이 생겼으면 받는다', async () => {
    answer(404, 200)
    expect(await receive('a', text, [])).toBe('ok')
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

  it('답이 오지 않는 요청은 끊고 다시 부른다', async () => {
    vi.useFakeTimers()
    let n = 0
    vi.stubGlobal(
      'fetch',
      (_: string, o: RequestInit) =>
        new Promise((done, fail) => {
          if (n++) done(new Response('ok'))
          else o.signal!.addEventListener('abort', () => fail(new DOMException('끊음', 'AbortError')))
        }),
    )
    const got = receive('a', text, [1])
    await vi.advanceTimersByTimeAsync(13_000)
    expect(await got).toBe('ok')
    expect(n).toBe(2)
    vi.useRealTimers()
  })
})
