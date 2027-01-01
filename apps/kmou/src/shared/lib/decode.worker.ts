import { MeshoptDecoder } from 'meshoptimizer'
import { parseContainer } from './container'

export type DecodeRequest = { id: number; url: string; kind: 'bin' | 'image'; size?: number; once?: boolean }

const gunzip = async (body: ReadableStream<Uint8Array<ArrayBuffer>>) =>
  new Uint8Array(await new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())

/** 지하철과 승강기에서 잠깐 끊긴 것은 기다렸다 다시 받는다. 없는 파일(4xx)은 다시 불러도 없다 */
const WAITS = [400, 1500, 4000]
const receive = async (url: string, tries: number) => {
  for (let n = 0; ; n++) {
    const res = await fetch(url).catch((e: unknown) => {
      if (n >= tries) throw e
    })
    if (res?.ok) return res
    if (res && (n >= tries || (res.status < 500 && res.status !== 429))) throw new Error(`${res.status} ${url}`)
    await new Promise((r) => setTimeout(r, WAITS[n]))
  }
}

self.onmessage = async (e: MessageEvent<DecodeRequest>) => {
  const { id, url, kind, size, once } = e.data
  try {
    const res = await receive(url, once ? 0 : WAITS.length)
    if (!res.body) throw new Error(`빈 답 ${url}`)
    if (kind === 'image') {
      const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      const w = size ?? bmp.width
      const h = size ?? bmp.height
      const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(bmp, 0, 0, w, h)
      const { data } = ctx.getImageData(0, 0, w, h)
      self.postMessage({ id, width: w, height: h, pixels: data }, { transfer: [data.buffer] })
      return
    }
    await MeshoptDecoder.ready
    const out = parseContainer(await gunzip(res.body), MeshoptDecoder)
    self.postMessage({ id, ...out }, { transfer: Object.values(out.data).map((a) => a.buffer) })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
