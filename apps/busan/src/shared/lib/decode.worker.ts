import { MeshoptDecoder } from 'meshoptimizer'
import { encodeWithMips, type BlockFormat } from './block-encode'
import { parseContainer } from './container'
import { receive } from './receive'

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

/**
 * 다 받은 뒤에 푼다. WebKit은 받으면서 풀면 큰 파일에서 끊기거나 여덟 배 넘게 느리다(9.2MB가 0.5초 대 8초).
 * 풀린 크기는 gzip의 끝 네 바이트에 있다. 그만큼만 잡아 바로 채운다. Response로 모으면 그동안 같은 것이 두 벌 있어 아이폰의 탭 메모리가 빠듯하다
 */
const gunzip = async (packed: ArrayBuffer) => {
  const out = new Uint8Array(new DataView(packed).getUint32(packed.byteLength - 4, true))
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  let at = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    out.set(value, at)
    at += value.length
  }
  if (at !== out.length) throw new Error(`압축을 푼 크기가 다르다(${at}/${out.length})`)
  return out
}

/**
 * 받는 일은 겹쳐도 푸는 일은 하나씩 한다. 서버의 답을 기다리는 시간(공개 주소는 파일마다 0.26초)이 받는 시간보다 길어 겹쳐 받아야 빠르고,
 * 함께 풀면 풀린 그림이 여러 장 겹쳐 아이폰의 탭 메모리를 넘긴다
 */
let turn: Promise<unknown> = Promise.resolve()
const inTurn = <T>(f: () => Promise<T>): Promise<T> => {
  const mine = turn.then(f)
  turn = mine.catch(() => undefined)
  return mine
}

self.onmessage = async (e: MessageEvent<DecodeRequest>) => {
  const { id, url, kind, size, shrink = 1, max = Infinity, bytes, blocks } = e.data
  try {
    /** 통신으로 온 크기. 빠르기를 잰다(link-speed.ts) */
    let wire = 0
    const get = <T>(read: (r: Response) => Promise<T>) =>
      bytes
        ? read(new Response(bytes))
        : receive(url, (r) => {
            wire = Number(r.headers.get('content-length') ?? 0)
            return read(r)
          })
    if (kind === 'image') {
      const file = await get((r) => r.blob())
      await inTurn(async () => {
        const bmp = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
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
      })
      return
    }
    const packed = await get((r) => r.arrayBuffer())
    await inTurn(async () => {
      await MeshoptDecoder.ready
      const out = parseContainer(await gunzip(packed), MeshoptDecoder)
      self.postMessage({ id, wire, ...out }, { transfer: Object.values(out.data).map((a) => a.buffer) })
    })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
