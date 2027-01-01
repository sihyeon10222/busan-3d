/** 다시 부르기까지 기다리는 시간(ms) */
const WAITS = [300, 1000, 2500, 6000]

/** 이만큼(ms) 아무것도 오지 않으면 멈춘 연결로 보고 끊는다. 느린 통신에서 큰 파일이 천천히 오는 것은 끊지 않는다 */
const STALL = 12_000

/** 다시 불러도 같은 답이 올 것. 없는 파일(404)이 그렇다 */
class Refused extends Error {}

/**
 * 받아서 read로 읽는다. 끊긴 연결, 답이 없이 멈춘 연결과 서버의 일시 오류(5xx, 429)는 몇 번 다시 부른다. 공개 서버는 120개에 한둘꼴로 500을 내고,
 * WebKit은 요청이 몰리면 연결을 끊는다. 한 번에 포기하면 건물이나 구역이 통째로 빠진 채 남는다. 읽는 도중에 끊긴 것도 처음부터 다시 받는다.
 */
export const receive = async <T>(url: string, read: (r: Response) => Promise<T>, waits = WAITS, stall = STALL): Promise<T> => {
  for (let k = 0; ; k++) {
    const cut = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const wait = () => {
      clearTimeout(timer)
      timer = setTimeout(() => cut.abort(new Error(`멈춤 ${url}`)), stall)
    }
    wait()
    try {
      const r = await fetch(url, { signal: cut.signal })
      if (!r.ok) {
        const why = `${r.status} ${url}`
        throw r.status >= 500 || r.status === 429 || r.status === 408 ? new Error(why) : new Refused(why)
      }
      // 조각이 올 때마다 시계를 되감는다. 다 모은 뒤에 넘긴다(WebKit은 흐르는 본문을 한 번 더 거르면 끊기거나 느리다)
      const parts: Uint8Array<ArrayBuffer>[] = []
      const body = r.body?.getReader()
      for (let p = await body?.read(); p && !p.done; p = await body!.read()) {
        wait()
        parts.push(p.value)
      }
      clearTimeout(timer)
      return await read(new Response(new Blob(parts), { headers: r.headers }))
    } catch (e) {
      if (e instanceof Refused || k >= waits.length) throw e
      // 한꺼번에 끊긴 것들이 한꺼번에 다시 몰리지 않게 흩는다
      await new Promise((done) => setTimeout(done, waits[k] * (0.7 + Math.random() * 0.6)))
    } finally {
      clearTimeout(timer)
    }
  }
}
