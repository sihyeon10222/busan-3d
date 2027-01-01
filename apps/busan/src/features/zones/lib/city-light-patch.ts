import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  NearestFilter,
  RGBAFormat,
  RedFormat,
  UnsignedByteType,
  Vector2,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { CITY_SIZE, maps } from '../../../shared/tsl/world'

/** 도시 그림 위의 한 조각: 왼쪽 위 화소와 크기 */
interface Patch {
  at: [number, number]
  size: [number, number]
}

const paste = (renderer: WebGPURenderer, map: unknown, piece: DataTexture, at: [number, number]) => {
  piece.minFilter = piece.magFilter = NearestFilter
  piece.unpackAlignment = 1
  piece.needsUpdate = true
  renderer.copyTextureToTexture(piece, (map as { value: Texture }).value, null, new Vector2(...at))
  piece.dispose()
}

/**
 * 도시 전체의 빛 그림에서 구역의 몫만 고쳐 쓴다. 원래보다 정확한 값이므로 구역이 꺼져도 되돌리지 않는다.
 * - 지형(8m 칸): 해가 드는지(world.ts의 bakedSun)를 이 그림에서 잰 높이로 정한다. 10m 지형이 실제 바닥보다 높은 곳은 땅속으로 여겨져 해가 들지 않는다.
 * - 불빛(4m 칸): 구역이 세운 가로등이 밤에 바닥을 비춘다(world.ts의 lampLight).
 */
export const patchCityLight = (renderer: WebGPURenderer, c: Container) => {
  ;(c.head.sun as Patch[]).forEach(({ at, size }, i) => {
    const z = Uint16Array.from(c.data[`t${i}`] as Uint16Array, (v) => DataUtils.toHalfFloat(v / 100 - 10))
    paste(renderer, maps.terrain, new DataTexture(z, size[0], size[1], RedFormat, HalfFloatType), at)
  })
  const { at, size } = c.head.lamps as Patch
  lampPatches.push({ data: c.data.lamps as Uint8Array<ArrayBuffer>, at, size })
  pasted = null
  followLamps(renderer)
}

/** 구역들이 고쳐 쓸 불빛 조각. 메모리를 아끼는 기기는 해가 질 때 불빛 그림을 받으므로, 그림이 바뀌면 다시 붙인다 */
const lampPatches: (Patch & { data: Uint8Array<ArrayBuffer> })[] = []
let pasted: Texture | null = null

/** 매 프레임 부른다. 불빛 그림이 새로 왔으면 조각을 붙인다. */
export const followLamps = (renderer: WebGPURenderer) => {
  const map = (maps.lamps as { value: Texture }).value
  if (map === pasted) return
  pasted = map
  for (const { data, at, size } of lampPatches) {
    const lamps = shrinkPatch(data, at, size, map)
    if (lamps) paste(renderer, maps.lamps, new DataTexture(lamps.data, lamps.size[0], lamps.size[1], RGBAFormat, UnsignedByteType), lamps.at)
  }
}

/** 조각의 자리는 4m 칸(한 변 4500) 기준이다. 기기 단계가 불빛 그림을 줄여 올렸으면 조각도 같은 칸에 맞춰 평균해 줄인다. */
const shrinkPatch = (data: Uint8Array<ArrayBuffer>, at: [number, number], size: [number, number], map: Texture) => {
  const width = (map.image as { width?: number } | undefined)?.width
  if (!width) return null
  const k = Math.round(CITY_SIZE / 4 / width)
  if (k <= 1) return { data, at, size }
  // 줄인 그림의 칸 경계에 맞는 데서 시작해야 옆 칸과 섞이지 않는다
  const to: [number, number] = [Math.ceil(at[0] / k), Math.ceil(at[1] / k)]
  const skip = [to[0] * k - at[0], to[1] * k - at[1]]
  const n: [number, number] = [Math.floor((size[0] - skip[0]) / k), Math.floor((size[1] - skip[1]) / k)]
  if (n[0] < 1 || n[1] < 1) return null
  const out = new Uint8Array(n[0] * n[1] * 4)
  for (let y = 0; y < n[1]; y++)
    for (let x = 0; x < n[0]; x++)
      for (let ch = 0; ch < 4; ch++) {
        let sum = 0
        for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) sum += data[((skip[1] + y * k + j) * size[0] + skip[0] + x * k + i) * 4 + ch]
        out[(y * n[0] + x) * 4 + ch] = Math.round(sum / (k * k))
      }
  return { data: out, at: to, size: n }
}
