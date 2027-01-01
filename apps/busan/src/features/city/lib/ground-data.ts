import { ClampToEdgeWrapping, DataArrayTexture, LinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType } from 'three/webgpu'
import { loadJson, loadPixels, urgently } from '../../../shared/lib/loader'
import { fillTurfMask } from './turf-mask'

export { DATA_REACH } from './surface-codes'

/**
 * 가까운 타일의 분류·거리 그림(ground/<타일>_k.webp)을 담는 배열. R 분류와 부지 갈래, G 포장 가장자리까지의 부호 있는 거리, B 건물까지의 거리, A 맨땅의 몫(turf-mask.ts가 받은 뒤에 채운다).
 * 밉맵을 두지 않는다: 분류 번호는 섞이면 안 되고, 거리로 그리는 띠는 셰이더가 화소 크기에 맞춰 흐린다.
 */
export class GroundData {
  readonly texture: DataArrayTexture
  readonly size: number
  private filled: Uint8Array
  private tiles: Promise<Set<string>> | null = null

  /** size 0이면 그림을 받지 않는다(낮은 기기 단계). half면 절반 크기(_k2)를 받는다 */
  constructor(
    layers: number,
    private mode: 'full' | 'half' | 'off' = 'full',
  ) {
    this.size = mode === 'off' ? 1 : mode === 'half' ? 512 : 1024
    const n = mode === 'off' ? 1 : layers
    this.filled = new Uint8Array(layers)
    const t = new DataArrayTexture(new Uint8Array(this.size * this.size * 4 * n), this.size, this.size, n)
    t.format = RGBAFormat
    t.type = UnsignedByteType
    t.colorSpace = NoColorSpace
    t.generateMipmaps = false
    t.minFilter = t.magFilter = LinearFilter
    t.wrapS = t.wrapT = ClampToEdgeWrapping
    this.texture = t
  }

  /** GPU에 올라가는 크기(MB) */
  get megabytes() {
    const img = this.texture.image as { data: Uint8Array }
    return img.data.byteLength / 1e6
  }

  private list() {
    return (this.tiles ??= loadJson<{ tiles: string[] }>('ground/k.json').then(
      (j) => new Set(j.tiles),
      () => new Set<string>(),
    ))
  }

  /** 타일의 그림을 층에 채운다. first면 다른 요청보다 먼저 받는다. 그림이 없는 타일(옛 자료)은 비워 두고 재질이 옛 방식으로 그린다. */
  async fill(id: string, layer: number, first = false) {
    this.filled[layer] = 0
    if (this.mode === 'off' || !(await this.list()).has(id)) return
    const get = () => loadPixels(`ground/${id}_${this.mode === 'half' ? 'k2' : 'k'}.webp`)
    const px = await (first ? urgently(get) : get()).catch(() => null)
    if (!px || px.width !== this.size) return
    await fillTurfMask(px.pixels, this.size)
    ;(this.texture.image.data as Uint8Array).set(px.pixels, layer * this.size * this.size * 4)
    this.texture.addLayerUpdate(layer)
    this.texture.needsUpdate = true
    this.filled[layer] = 1
  }

  /** 그 층의 화소(동쪽으로 u, 남쪽으로 v. 0~1)에 담긴 값의 자리. texture.image.data의 색인 */
  indexAt(layer: number, u: number, v: number) {
    const at = (k: number) => Math.min(this.size - 1, Math.max(0, Math.floor(k * this.size)))
    return ((layer * this.size + at(v)) * this.size + at(u)) * 4
  }

  /** 그 층에 그림이 들어 있으면 1 */
  has(layer: number) {
    return this.filled[layer] ?? 0
  }
}
