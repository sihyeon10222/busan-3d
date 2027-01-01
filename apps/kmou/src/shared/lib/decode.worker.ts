import { MeshoptDecoder } from 'meshoptimizer'
import { parseContainer } from './container'
import { receive } from './receive'

export type DecodeRequest = { id: number; url: string; kind: 'bin' | 'image'; size?: number; once?: boolean }

/** 다 받은 뒤에 푼다. WebKit은 받으면서 풀면 큰 파일에서 끊기거나 몇 배 느리다 */
const gunzip = async (packed: Blob) => new Uint8Array(await new Response(packed.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())

self.onmessage = async (e: MessageEvent<DecodeRequest>) => {
  const { id, url, kind, size, once } = e.data
  try {
    // once면 부르는 쪽이 쉬었다 다시 부른다
    const waits = once ? [] : undefined
    if (kind === 'image') {
      const bmp = await createImageBitmap(await receive(url, (r) => r.blob(), waits), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      const w = size ?? bmp.width
      const h = size ?? bmp.height
      const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(bmp, 0, 0, w, h)
      const { data } = ctx.getImageData(0, 0, w, h)
      self.postMessage({ id, width: w, height: h, pixels: data }, { transfer: [data.buffer] })
      return
    }
    await MeshoptDecoder.ready
    const out = parseContainer(await gunzip(await receive(url, (r) => r.blob(), waits)), MeshoptDecoder)
    self.postMessage({ id, ...out }, { transfer: Object.values(out.data).map((a) => a.buffer) })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
