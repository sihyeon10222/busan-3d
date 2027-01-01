import { brownLoop, insectLoop, leafLoop, whiteLoop } from './noise'

/** 미리 만들어 두는 고리들. 만드는 데 80ms쯤 걸려(M4 Pro) 첫 누름에서 만들면 화면이 멈칫한다. 여는 동안 하나씩 만들어 둔다 */
export interface Stock {
  white: AudioBuffer
  /** 좌우가 다른 잡음 */
  brown: AudioBuffer
  wide: AudioBuffer
  leaf: AudioBuffer
  /** 끊어 우는 풀벌레와 길게 우는 풀벌레 */
  chirp: AudioBuffer
  trill: AudioBuffer
}

/** 고리의 표본율. 소리 장치의 표본율은 켜 봐야 알 수 있는데, 다르면 재생할 때 브라우저가 맞춘다 */
const RATE = 48000

const bufferOf = (...channels: Float32Array[]) => {
  const b = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: RATE })
  channels.forEach((d, i) => b.copyToChannel(d as Float32Array<ArrayBuffer>, i))
  return b
}

/** 고리마다 만드는 법. 길이를 서로 다르게 두어 겹친 갈래가 같은 때에 되풀이되지 않게 한다 */
const RECIPES: { [K in keyof Stock]: (rand: () => number) => AudioBuffer } = {
  white: (r) => bufferOf(whiteLoop(RATE * 4, r)),
  brown: (r) => bufferOf(brownLoop(Math.floor(RATE * 9.1), r), brownLoop(Math.floor(RATE * 9.1), r)),
  wide: (r) => bufferOf(whiteLoop(Math.floor(RATE * 6.7), r), whiteLoop(Math.floor(RATE * 6.7), r)),
  leaf: (r) => bufferOf(leafLoop(RATE, 7.3, r)),
  chirp: (r) => bufferOf(insectLoop(RATE, 8.9, r, true)),
  trill: (r) => bufferOf(insectLoop(RATE, 6, r, false)),
}

export const makeStock = (rand: () => number) => Object.fromEntries(Object.entries(RECIPES).map(([k, f]) => [k, f(rand)])) as unknown as Stock

/** 하나 만들 때마다 쉬어 가며 만든다 */
export const makeStockSlowly = async (rand: () => number) => {
  const out: Partial<Stock> = {}
  for (const [k, f] of Object.entries(RECIPES)) {
    out[k as keyof Stock] = f(rand)
    await new Promise((r) => setTimeout(r))
  }
  return out as Stock
}
