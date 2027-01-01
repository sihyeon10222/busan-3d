import { bakeWaveLoop, type WaveTile } from './wave-bake'

self.onmessage = (e: MessageEvent<{ tile: WaveTile; size: number }>) => {
  const loop = bakeWaveLoop(e.data.tile, e.data.size)
  self.postMessage(loop, { transfer: [loop.pixels.buffer] })
}
