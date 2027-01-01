import {
  CompressedArrayTexture,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  RGBA_S3TC_DXT1_Format,
  RGBAFormat,
  RGB_ETC2_Format,
  RGFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type Texture,
} from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import type { BlockImage } from '../../../shared/lib/block-encode'
import { loadBlocks, loadJson, loadPixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { cameraViewMatrix, float, floor, max, mix, positionWorld, saturate, select, texture, uniformArray, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { vec4 } from './nodes'
import { patient } from './patient'

export { LAYER } from './layers'

interface TexIndex {
  size: number
  /** 기울기 그림의 한 변(화소) */
  slope: number
  layers: { name: string; size: number; slope: number; hue: number; mean: number[] }[]
}

const arrayTexture = (
  data: Uint8Array<ArrayBuffer>,
  size: number,
  layers: number,
  format: typeof RGBAFormat | typeof RGFormat | typeof RedFormat,
  repeat: boolean,
  srgb = false,
) => {
  const t = new DataArrayTexture(data, size, size, layers)
  t.format = format
  t.type = UnsignedByteType
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping
  t.anisotropy = 8
  t.unpackAlignment = 1
  t.needsUpdate = true
  return dropPixels(t)
}

/** 블록으로 압축한 그림들을 배열 한 장으로. 밉마다 층을 이어 붙인다 */
const blockTexture = (layers: BlockImage[], repeat: boolean, srgb: boolean) => {
  const { width, height, mips } = layers[0]
  const all = mips.map((m, k) => {
    const data = new Uint8Array(m.length * layers.length)
    layers.forEach((l, i) => data.set(l.mips[k], i * m.length))
    return { data, width: Math.max(1, width >> k), height: Math.max(1, height >> k) }
  })
  const format = device.limits.blocks === 'etc2' ? RGB_ETC2_Format : RGBA_S3TC_DXT1_Format
  const t = new CompressedArrayTexture(all as never, width, height, layers.length, format as never, UnsignedByteType)
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping
  t.anisotropy = 8
  t.needsUpdate = true
  return dropPixels(t)
}

const breathe = () => new Promise((r) => setTimeout(r))

/** 벽과 바닥이 함께 쓰는 재질 그림 배열. 색이 있는 것, 밝기만 있는 것, 기울기를 따로 두어 메모리를 줄인다. */
export class Surfaces {
  /** 그림 번호 -> 색 배열 또는 밝기 배열 안의 층 */
  private slot: number[]

  private constructor(
    private hue: Texture,
    private gray: Texture,
    private slope: Texture,
    readonly index: TexIndex,
  ) {
    const n = [0, 0]
    this.slot = index.layers.map((l) => n[l.hue ? 1 : 0]++)
  }

  private static once?: Promise<Surfaces>

  /** 재질 그림은 모든 구역이 함께 쓴다. */
  static shared() {
    return (Surfaces.once ??= Surfaces.load())
  }

  private static async load() {
    const index = await patient(() => loadJson<TexIndex>('zones/tex/index.json'))
    // 색과 밝기 그림은 기기 단계가 정한 만큼 줄여 올린다. 기울기 그림은 채널을 세로로 쌓아 둔 것이라 비율을 지켜 따로 줄인다
    const size = index.size / device.zones.shrink
    const n = size * size
    const bump = index.slope / device.zones.slope
    const h = bump * bump
    const count = index.layers.length
    const hues = index.layers.filter((l) => l.hue).length
    const blocks = device.compress ? device.limits.blocks : null
    const packed: BlockImage[] = []
    const hue = new Uint8Array(blocks ? 0 : n * 4 * hues)
    const gray = new Uint8Array(n * (count - hues))
    const slope = new Uint8Array(h * 2 * count)
    const at = [0, 0]
    const slot = index.layers.map((l) => at[l.hue ? 1 : 0]++)
    await Promise.all(
      index.layers.map(async (l, i) => {
        const id = String(i).padStart(2, '0')
        const path = `zones/tex/${id}_c.webp`
        const color = async () => {
          if (l.hue && blocks) return void (packed[slot[i]] = await patient(() => loadBlocks(path, size, blocks, false, device.zones.shrink)))
          const c = await patient(() => loadPixels(path, size, device.zones.shrink))
          if (l.hue) hue.set(c.pixels, slot[i] * n * 4)
          else for (let k = 0, o = slot[i] * n; k < n; k++) gray[o + k] = c.pixels[k * 4]
        }
        const [s] = await Promise.all([patient(() => loadPixels(`zones/tex/${id}_n.webp`, { shrink: device.zones.slope })), color()])
        const o = i * h * 2
        for (let k = 0; k < h; k++) {
          slope[o + k * 2] = s.pixels[k * 4]
          slope[o + k * 2 + 1] = s.pixels[(k + h) * 4]
        }
        await breathe()
      }),
    )
    return new Surfaces(
      blocks ? blockTexture(packed, true, false) : arrayTexture(hue, size, hues, RGBAFormat, true),
      arrayTexture(gray, size, count - hues, RedFormat, true),
      arrayTexture(slope, bump, count, RGFormat, true),
      index,
    )
  }

  private read(t: Texture, uv: N, layer: N, gx?: N, gy?: N): N {
    const s = texture(t, vec2(uv.x, uv.y.negate())).depth(layer)
    return gx ? s.grad(vec2(gx.x, gx.y.negate()), vec2(gy.x, gy.y.negate())) : s
  }

  /** 그림 하나의 밝기 배율(평균 1). uv는 m 단위를 그림 크기로 나눈 값이고 v가 위쪽. 기울기를 주면 분기 안에서도 읽을 수 있다. */
  shade(uv: N, i: number, gx?: N, gy?: N): N {
    const hue = this.index.layers[i].hue
    const c = this.read(hue ? this.hue : this.gray, uv, float(this.slot[i]), gx, gy)
    return hue ? c.g.mul(c.g).mul(2.5) : c.r.mul(c.r).mul(2.5)
  }

  /** 밝기만 있는 그림을 번호 노드로 고른다. */
  shadeAt(uv: N, i: N, gx?: N, gy?: N): N {
    const slots = uniformArray(this.slot)
    const c = this.read(this.gray, uv, slots.element(i.round().toInt()), gx, gy).r
    return c.mul(c).mul(2.5)
  }

  /** 그림 하나의 색 배율. */
  tint(uv: N, i: number, gx?: N, gy?: N): N {
    const c = this.read(this.hue, uv, float(this.slot[i]), gx, gy).rgb
    return c.mul(c).mul(2.5)
  }

  /** 표로 고른 그림의 색 배율. 두 배열을 모두 읽고 있는 쪽을 쓴다. */
  pick(uv: N, slot: N, hue: N): N {
    const a = this.read(this.hue, uv, slot).rgb
    const b = this.read(this.gray, uv, slot).r
    const c = select(hue.greaterThan(0.5), a, vec3(b))
    return c.mul(c).mul(2.5)
  }

  /** 높이의 기울기(가로, 세로). 배율은 그림마다 다르다. */
  relief(uv: N, layer: N, gx?: N, gy?: N): N {
    return this.read(this.slope, uv, layer, gx, gy)
      .rg.sub(128 / 255)
      .mul(255 / 127)
  }

  slopeOf(i: number) {
    return this.index.layers[i].slope
  }

  sizeOf(i: number) {
    return this.index.layers[i].size
  }

  /** layer 번호로 고르는 (크기, 기울기 배율) 표. */
  table(ids: number[], depth: (i: number) => number = () => 1) {
    return {
      size: uniformArray(ids.map((i) => this.sizeOf(i))),
      slope: uniformArray(ids.map((i, k) => this.slopeOf(i) * depth(k))),
      layer: uniformArray(ids.map((i) => i)),
      slot: uniformArray(ids.map((i) => this.slot[i])),
    }
  }
}

/** 구역의 간판·창 안 그림(scripts/web/zone_pictures.py). mask는 앞쪽 절반이 발광, 뒤쪽 절반이 불투명도. */
export const loadPictures = async (zone: string, pages: number) => {
  const shrink = device.zones.shrink
  const size = 2048 / shrink
  const thin = device.zones.compact ? 2 : 1
  const half = size / 2 / thin
  const blocks = device.compress ? device.limits.blocks : null
  const packed: BlockImage[] = []
  const base = new Uint8Array(blocks ? 0 : size * size * 4 * pages)
  const mask = new Uint8Array(half * half * 2 * pages)
  await Promise.all(
    Array.from({ length: pages }, async (_, i) => {
      const path = `zones/${zone}/pic_${i}.webp`
      const color = async () => {
        if (blocks) packed[i] = await patient(() => loadBlocks(path, size, blocks, true, shrink))
        else base.set((await patient(() => loadPixels(path, size, shrink))).pixels, i * size * size * 4)
      }
      const [m] = await Promise.all([
        // 발광과 불투명도를 세로로 쌓은 그림이라 비율을 지켜 줄인다
        patient(() => loadPixels(`zones/${zone}/pic_m_${i}.webp`, { shrink: shrink * thin })),
        color(),
      ])
      const n = half * half
      for (let k = 0; k < n; k++) {
        mask[(i * n + k) * 2] = m.pixels[k * 4]
        mask[(i * n + k) * 2 + 1] = m.pixels[(k + n) * 4]
      }
      await breathe()
    }),
  )
  return {
    base: blocks ? blockTexture(packed, false, true) : arrayTexture(base, size, pages, RGBAFormat, false, true),
    mask: arrayTexture(mask, half, pages, RGFormat, false),
  }
}

/** 세계 노이즈 그림의 채널마다 기본 칸 수가 다르다(도시 재질의 noise와 같은 규약). */
export const noise = (ch: 'x' | 'y' | 'z' | 'w', p: N, scale: number): N => maps.noise.sample(p.mul(scale / { x: 4, y: 4, z: 8, w: 32 }[ch]))[ch]

/** 폭 w(m)의 선이 화소를 덮는 비율. 화소보다 가늘어지면 그만큼 옅어져 멀리서 깜박이지 않는다. */
export const line = (dist: N, w: N, px: N): N => saturate(float(w).mul(0.5).sub(dist).div(max(px, 1e-5)).add(0.5)).mul(saturate(float(w).div(max(px, 1e-5))))

/** 세계 공간의 기울기(가로 접선, 세로 접선)로 법선을 기울여 화면 공간 법선을 만든다. */
export const tiltNormal = (n: N, t: N, b: N, s: N): N =>
  cameraViewMatrix.mul(vec4(vec3(n).sub(vec3(t).mul(s.x)).sub(vec3(b).mul(s.y)).normalize(), 0)).xyz.normalize()

/** 벽면의 오른쪽(밖에서 볼 때)과 위쪽 접선. */
export const wallFrame = (n: N) => {
  const t = vec3(n.z, 0, n.x.negate())
    .add(vec3(1e-5, 0, 0))
    .normalize()
  return { t, b: vec3(n).cross(t).normalize() }
}

/** 벽은 (가로, 높이), 바닥은 (동, 남)으로 펼친 세계 좌표. 색 얼룩에만 쓴다. */
export const flatWorld = (n: N): N => mix(vec2(positionWorld.x.add(positionWorld.z), positionWorld.y), positionWorld.xz, saturate(n.y.abs().sub(0.5).mul(4)))

export const cellOf = (v: N) => floor(v)
