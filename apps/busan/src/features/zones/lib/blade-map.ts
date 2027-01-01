import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGFormat, RGBAFormat, UnsignedByteType, type Texture } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'

/** 잔디밭의 그림(scripts/web/zones/bukhang.py의 lawn_map). step(m) 격자이고 원점은 남서쪽 모서리(동, 북), 0행이 남쪽 끝 */
export interface LawnMap {
  origin: [number, number]
  size: [number, number]
  step: number
  /** r 땅 높이(m), g 마른 정도(0~1) */
  ground: Texture
  /** r 가장자리까지 거리(-1~2m), g 발길에 닳은 정도, ba 땅의 기울기 */
  cover: Texture
  /** (동, 북)의 땅 높이 */
  heightAt(x: number, y: number): number
  /** 남서쪽 모서리가 (동, 북)이고 한 변이 size인 네모에 잔디가 있는지 */
  planted(x: number, y: number, size: number): boolean
}

/** 잔디가 있는지 훑어 두는 칸(m) */
const BLOCK = 4

export const lawnMap = (c: Container): LawnMap => {
  const { origin, size, step } = c.head.lawn as { origin: [number, number]; size: [number, number]; step: number }
  const [w, h] = size
  const z = c.data.h as Uint16Array
  const dry = c.data.d as Uint8Array
  const cover = c.data.b as Uint8Array<ArrayBuffer>
  const metres = (v: number) => v / 400 - 4
  const smooth = (t: DataTexture) => {
    t.minFilter = t.magFilter = LinearFilter
    t.needsUpdate = true
    return t
  }
  const ground = new Uint16Array(w * h * 2)
  for (let i = 0; i < w * h; i++) {
    ground[i * 2] = DataUtils.toHalfFloat(metres(z[i]))
    ground[i * 2 + 1] = DataUtils.toHalfFloat(dry[i] / 255)
  }
  const nx = Math.ceil((w * step) / BLOCK)
  const has = new Uint8Array(nx * Math.ceil((h * step) / BLOCK))
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) if (cover[(j * w + i) * 4] > 80) has[Math.floor((j * step) / BLOCK) * nx + Math.floor((i * step) / BLOCK)] = 1
  const at = (x: number, y: number) => {
    const i = Math.min(w - 1, Math.max(0, Math.floor((x - origin[0]) / step)))
    const j = Math.min(h - 1, Math.max(0, Math.floor((y - origin[1]) / step)))
    return j * w + i
  }
  return {
    origin,
    size,
    step,
    ground: smooth(new DataTexture(ground, w, h, RGFormat, HalfFloatType)),
    cover: smooth(new DataTexture(cover, w, h, RGBAFormat, UnsignedByteType)),
    heightAt: (x, y) => metres(z[at(x, y)]),
    planted(x, y, side) {
      const i0 = Math.floor((x - origin[0]) / BLOCK)
      const j0 = Math.floor((y - origin[1]) / BLOCK)
      const n = Math.ceil(side / BLOCK)
      for (let j = j0; j < j0 + n; j++) for (let i = i0; i < i0 + n; i++) if (i >= 0 && i < nx && has[j * nx + i]) return true
      return false
    },
  }
}
