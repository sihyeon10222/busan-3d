import { bakeWaveLoop, type WaveTile } from './wave-bake'

self.onmessage = (e: MessageEvent<WaveTile>) => {
  const loop = bakeWaveLoop(e.data)
  self.postMessage(loop, { transfer: [loop.pixels.buffer] })
}
