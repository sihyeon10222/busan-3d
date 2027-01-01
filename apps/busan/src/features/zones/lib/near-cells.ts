import { DataTexture, NearestFilter, RedFormat, UnsignedByteType } from 'three/webgpu'
import { ivec2, texture, type N } from '../../../shared/tsl/tsl'
import { textureLoad } from './nodes'

/** 가까운 칸의 크기(m). scripts/web/zone_buildings.py의 near 칸과 같다. */
export const CELL = 50

/**
 * 어느 칸이 가까운 단계로 바뀌었는지 적은 작은 그림.
 * 먼 단계는 구역 전체가 한 덩어리라, 정점 단계에서 이 그림을 보고 바뀐 칸의 것만 접어 없앤다.
 */
export class NearCells {
  private map: DataTexture
  readonly x0: number
  readonly y0: number
  private nx: number
  private ny: number

  constructor(bounds: [number, number, number, number]) {
    this.x0 = Math.floor(bounds[0] / CELL) - 1
    this.y0 = Math.floor(bounds[1] / CELL) - 1
    this.nx = Math.ceil(bounds[2] / CELL) + 1 - this.x0
    this.ny = Math.ceil(bounds[3] / CELL) + 1 - this.y0
    this.map = new DataTexture(new Uint8Array(this.nx * this.ny), this.nx, this.ny, RedFormat, UnsignedByteType)
    this.map.minFilter = this.map.magFilter = NearestFilter
    this.map.unpackAlignment = 1
    this.map.needsUpdate = true
  }

  dispose() {
    this.map.dispose()
  }

  set(x: number, y: number, on: boolean) {
    const i = x - this.x0
    const j = y - this.y0
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return
    ;(this.map.image.data as Uint8Array)[j * this.nx + i] = on ? 255 : 0
    this.map.needsUpdate = true
  }

  /** 정점의 칸(x0, y0에서 잰 번호)이 가까운 단계로 바뀌었으면 1. */
  shown(x: N, y: N): N {
    return textureLoad(texture(this.map), ivec2(x, y)).r
  }
}
