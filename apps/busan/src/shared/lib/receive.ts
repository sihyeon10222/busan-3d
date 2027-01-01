/** 다시 부르기까지 기다리는 시간(ms) */
const WAITS = [300, 1000, 2500, 6000]

/**
 * 멈춘 요청을 끊기까지(ms): 답이 오기 시작할 때까지, 그리고 크기에 견준 받는 시간(초당 200KB).
 * 느린 통신에서 되풀이해 끊지 않게 다시 부를 때마다 두 배로 늘린다
 */
const PATIENCE = { start: 12_000, body: 15_000, perByte: 1 / 200 }

/** 다시 불러도 같은 답이 올 것. 브라우저에 남은 것을 건너뛰고도 없는 파일(404)이 그렇다 */
class Refused extends Error {}

/**
 * 받아서 read로 읽는다. 끊긴 연결과 서버의 일시 오류(5xx, 429)는 몇 번 다시 부른다. 공개 서버는 120개에 한둘꼴로 500을 내고,
 * WebKit은 요청이 몰리면 연결을 끊는다. 한 번에 포기하면 건물이나 구역이 통째로 빠진 채 남는다. 읽는 도중에 끊긴 것도 처음부터 다시 받는다.
 * 자료의 머리말은 한 해 동안 두라고 하는데 404에도 붙는다. 새 판이 퍼지는 사이에 받은 404가 남으면 그 기기에서는 내내 빠지므로 한 번은 새로 묻는다.
 */
export const receive = async <T>(url: string, read: (r: Response) => Promise<T>, waits = WAITS): Promise<T> => {
  let fresh = false
  for (let k = 0; ; k++) {
    const stop = new AbortController()
    let timer = setTimeout(() => stop.abort(), PATIENCE.start * 2 ** k)
    try {
      const r = await fetch(url, { signal: stop.signal, cache: fresh ? 'reload' : 'default' })
      clearTimeout(timer)
      const size = Number(r.headers.get('content-length') ?? 0)
      timer = setTimeout(() => stop.abort(), (PATIENCE.body + size * PATIENCE.perByte) * 2 ** k)
      if (r.status === 404 && !fresh) {
        fresh = true
        k--
        continue
      }
      if (!r.ok) {
        const why = `${r.status} ${url}`
        throw r.status >= 500 || r.status === 429 || r.status === 408 ? new Error(why) : new Refused(why)
      }
      return await read(r)
    } catch (e) {
      if (e instanceof Refused || k >= waits.length) throw e
      // 한꺼번에 끊긴 것들이 한꺼번에 다시 몰리지 않게 흩는다
      await new Promise((done) => setTimeout(done, waits[k] * (0.7 + Math.random() * 0.6)))
    } finally {
      clearTimeout(timer)
    }
  }
}
