import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, type Texture } from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { AREA_SIZE } from '../../../shared/tsl/world'

/** 범위의 지면 높이와 육지 표시(scripts/bootstrap_data.py의 ground()) */
export interface Ground {
  size: number
  /** 칸 가운데의 높이(m). 0행이 북쪽 */
  height: Float32Array
  land: Uint8Array
  /** three 좌표의 지면 높이(이중 선형 보간) */
  at(x: number, z: number): number
  isLand(x: number, z: number): boolean
}

export const readGround = (data: Uint8Array, land: Uint8Array, size: number, scale: number): Ground & { texture: Texture } => {
  const n = size * size
  const height = new Float32Array(n)
  const half = new Uint16Array(n)
  const lo = data.subarray(0, n)
  const hi = data.subarray(n)
  for (let y = 0; y < size; y++) {
    let v = 0
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      // 가로로 차분해 둔 값을 줄마다 다시 쌓는다
      v = (v + (lo[i] | (hi[i] << 8))) & 0xffff
      // 물가의 땅은 0보다 낮다. 부호를 되살리지 않으면 -0.2m가 3,276m로 읽힌다
      height[i] = ((v << 16) >> 16) / scale
      half[i] = DataUtils.toHalfFloat(height[i])
    }
  }
  const texture = new DataTexture(half, size, size, RedFormat, HalfFloatType)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  dropPixels(texture)
  const cell = (v: number) => Math.min(size - 1.001, Math.max(0, ((v + AREA_SIZE / 2) / AREA_SIZE) * size - 0.5))
  return {
    size,
    height,
    land,
    texture,
    at(x, z) {
      const u = cell(x)
      const v = cell(z)
      const i = Math.floor(v) * size + Math.floor(u)
      const a = u % 1
      const b = v % 1
      // 뭍 위의 자리는 뭍의 칸만으로 보간한다. 바다의 칸(높이 0)을 섞으면 안벽의 끝 2m가 물 쪽으로 꺼진다
      if (land[Math.round(v) * size + Math.round(u)] === 1) {
        let sum = 0
        let weight = 0
        for (const [j, w] of [
          [i, (1 - a) * (1 - b)],
          [i + 1, a * (1 - b)],
          [i + size, (1 - a) * b],
          [i + size + 1, a * b],
        ]) {
          if (land[j] !== 1) continue
          sum += height[j] * w
          weight += w
        }
        if (weight > 0) return sum / weight
      }
      return (height[i] * (1 - a) + height[i + 1] * a) * (1 - b) + (height[i + size] * (1 - a) + height[i + size + 1] * a) * b
    },
    isLand: (x, z) => land[Math.round(cell(z)) * size + Math.round(cell(x))] === 1,
  }
}
