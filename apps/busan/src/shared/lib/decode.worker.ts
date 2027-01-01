import { MeshoptDecoder } from 'meshoptimizer'
import { encodeWithMips, type BlockFormat } from './block-encode'
import { parseContainer } from './container'

/** size: 이 크기의 정사각으로 맞춘다. shrink: 한 변을 이 수로 나눈다. max: 긴 변의 상한(장치의 그림 한도) */
/** bytes가 있으면 받지 않고 그것을 푼다(미리 받아 둔 묶음 파일). blocks가 있으면 그림을 밉까지 블록 압축해 돌려준다(block-encode.ts) */
export type DecodeRequest = {
  id: number
  url: string
  kind: 'bin' | 'image'
  size?: number
  shrink?: number
  max?: number
  bytes?: ArrayBuffer
  blocks?: { format: BlockFormat; srgb: boolean }
}

/**
 * 줄인 한 변. 나누어떨어지면 그대로 쓴다(4500의 절반은 2250이어야 구역이 붙이는 불빛 조각의 칸이 맞는다).
 * 떨어지지 않으면 4의 배수로 맞춘다. 채널을 세로로 쌓은 그림(나무, 잎)이 있다. tools/small-data.py의 fit과 같은 식이다
 */
const fit = (v: number, k: number) => (Number.isInteger(v * k) ? v * k : Math.max(4, Math.round((v * k) / 4) * 4))

const gunzip = async (body: ReadableStream<Uint8Array<ArrayBuffer>>) =>
  new Uint8Array(await new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())

self.onmessage = async (e: MessageEvent<DecodeRequest>) => {
  const { id, url, kind, size, shrink = 1, max = Infinity, bytes, blocks } = e.data
  try {
    const res = bytes ? new Response(bytes) : await fetch(url)
    if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`)
    /** 통신으로 온 크기. 빠르기를 잰다(link-speed.ts) */
    const wire = bytes ? 0 : Number(res.headers.get('content-length') ?? 0)
    if (kind === 'image') {
      const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      const k = size ? 1 : Math.min(1 / shrink, max / Math.max(bmp.width, bmp.height))
      const w = size ?? (k < 1 ? fit(bmp.width, k) : bmp.width)
      const h = size ?? (k < 1 ? fit(bmp.height, k) : bmp.height)
      const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
      // 절반보다 더 줄일 때 기본 보간은 화소를 건너뛴다
      if (w * 2 < bmp.width) ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bmp, 0, 0, w, h)
      bmp.close()
      const { data } = ctx.getImageData(0, 0, w, h)
      if (blocks) {
        const out = encodeWithMips(data, w, h, blocks.format, blocks.srgb)
        self.postMessage({ id, wire, ...out }, { transfer: out.mips.map((m) => m.buffer) })
        return
      }
      self.postMessage({ id, wire, width: w, height: h, pixels: data }, { transfer: [data.buffer] })
      return
    }
    await MeshoptDecoder.ready
    const out = parseContainer(await gunzip(res.body), MeshoptDecoder)
    self.postMessage({ id, wire, ...out }, { transfer: Object.values(out.data).map((a) => a.buffer) })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
