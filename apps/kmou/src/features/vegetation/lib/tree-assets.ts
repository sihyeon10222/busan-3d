import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  RGFormat,
  RepeatWrapping,
  UnsignedByteType,
  Vector4,
  type Texture,
} from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { loadBin, loadPixels, type Pixels } from '../../../shared/lib/loader'
import { uniformArray, type N } from '../../../shared/tsl/tsl'
import { branches, leafCards, type Shape } from './tree-shape'

/** 잎과 줄기. 재질이 달라 형상도 나눈다 */
export interface TreeParts {
  leaf: BufferGeometry
  wood: BufferGeometry
}

export interface TreeAssets {
  names: string[]
  /** 눈앞(높음과 최고만), 가까이, 멀리. 원형의 번호로 찾는다 */
  near: TreeParts[] | null
  mid: TreeParts[]
  far: TreeParts[]
  /** 잎 그림: 밝기, 법선 x, y, 불투명도 */
  leaf: DataTexture
  /** 잎마다 다른 값, 단풍이 먼저 드는 정도 */
  leafId: DataTexture
  /** 껍질 네 층: 밝기, 법선 x, y, 골의 어두움 */
  bark: DataArrayTexture
  /** 원형마다의 그림 틀: 한가운데의 높이와 반지름(m) */
  frames: { center: number; radius: number }[]
  /** 셰이더가 읽는 원형마다의 값: 수관의 한가운데 높이, 옆 반지름, 위아래 반지름 */
  hearts: N
  /** 껍질의 층 번호 */
  layers: N
}

const finish = <T extends Texture>(t: T, anisotropy: number, wrap: typeof ClampToEdgeWrapping | typeof RepeatWrapping): T => {
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = wrap
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = anisotropy
  t.needsUpdate = true
  return dropPixels(t)
}

/** 채널을 세로로 쌓은 회색 그림을 한 장으로 되돌린다. */
const unstack = (p: Pixels, channels: 2 | 4) => {
  const n = (p.width * p.height) / channels
  const out = new Uint8Array(n * channels)
  for (let c = 0; c < channels; c++) for (let i = 0, s = c * n * 4; i < n; i++) out[i * channels + c] = p.pixels[s + i * 4]
  return finish(new DataTexture(out, p.width, p.height / channels, channels === 4 ? RGBAFormat : RGFormat, UnsignedByteType), 4, ClampToEdgeWrapping)
}

/** 껍질: 채널은 세로로, 층은 가로로 놓인 회색 그림 -> 배열 그림 */
const layered = (p: Pixels, layers: number) => {
  const w = p.width / layers
  const h = p.height / 4
  const out = new Uint8Array(w * h * layers * 4)
  for (let l = 0; l < layers; l++)
    for (let c = 0; c < 4; c++)
      for (let y = 0; y < h; y++) {
        let s = ((c * h + y) * p.width + l * w) * 4
        for (let x = 0, o = ((l * h + y) * w + 0) * 4 + c; x < w; x++, s += 4, o += 4) out[o] = p.pixels[s]
      }
  const t = new DataArrayTexture(out, w, h, layers)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  return finish(t, 8, RepeatWrapping)
}

const geometry = (s: Shape) => {
  const g = new BufferGeometry()
  const verts = s.pos.length / 3
  g.setAttribute('position', new BufferAttribute(s.pos, 3))
  g.setAttribute('normal', new BufferAttribute(s.normal, 4, true))
  g.setAttribute('axis', new BufferAttribute(s.axis, 4, true))
  g.setAttribute('uv', new BufferAttribute(s.uv, 2))
  g.setAttribute('info', new BufferAttribute(s.info, 4, true))
  g.setIndex(new BufferAttribute(verts < 65536 ? new Uint16Array(s.index) : s.index, 1))
  return g
}

interface Head {
  names: string[]
  layer: number[]
  views: { rows: { center: number; radius: number }[] }
  lods: { kind: number; lod: number; c0: number; cn: number; b0: number; bn: number }[]
}

/** 둘레를 몇 모로 나눌지. 굵을수록, 가까운 단계일수록 잘게 */
const SIDES = [
  (r: number) => (r > 0.09 ? 14 : r > 0.045 ? 9 : r > 0.018 ? 6 : 4),
  (r: number) => (r > 0.09 ? 8 : r > 0.045 ? 6 : 4),
  (r: number) => (r > 0.06 ? 5 : 3),
]

/** small이면 그림을 절반 크기로 받고 눈앞의 단계를 받지 않는다. 휴대폰의 처음 받는 양을 줄인다 */
export const loadTreeAssets = async (small = false): Promise<TreeAssets> => {
  const tag = small ? '_s' : ''
  const [base, close, leaf, id, bark] = await Promise.all([
    loadBin('vegetation/trees.bin'),
    small ? null : loadBin('vegetation/trees_near.bin'),
    loadPixels(`vegetation/leaf${tag}.webp`),
    loadPixels(`vegetation/leaf_id${tag}.webp`),
    loadPixels(`vegetation/bark${tag}.webp`),
  ])
  const head = base.head as unknown as Head
  const sets: TreeParts[][] = [[], [], []]
  for (const file of [base, close]) {
    if (!file) continue
    const d = file.data as Record<string, never>
    for (const m of (file.head as unknown as Head).lods)
      sets[m.lod][m.kind] = {
        leaf: geometry(leafCards(d.c_a, d.c_b, d.c_c, m.c0, m.cn, leaf.width / 4)),
        wood: geometry(branches(d.b_a, d.b_b, m.b0, m.bn, SIDES[m.lod])),
      }
  }
  const frames = head.views.rows
  // 수관은 원형의 위쪽 2/3에 있다. 한가운데를 조금 낮춰 잡아 옆의 잎도 하늘을 비스듬히 본다
  const hearts = frames.map((f, i) => {
    const pos = sets[1][i].leaf.getAttribute('position')
    let [low, high, wide] = [1e9, -1e9, 0]
    for (let v = 0; v < pos.count; v++) {
      low = Math.min(low, pos.getY(v))
      high = Math.max(high, pos.getY(v))
      wide = Math.max(wide, Math.hypot(pos.getX(v), pos.getZ(v)))
    }
    return new Vector4(low + (high - low) * 0.4, wide || f.radius, (high - low) * 0.6 || f.radius, 0)
  })
  return {
    names: head.names,
    near: close ? sets[0] : null,
    mid: sets[1],
    far: sets[2],
    leaf: unstack(leaf, 4),
    leafId: unstack(id, 2),
    bark: layered(bark, 4),
    frames,
    hearts: uniformArray(hearts),
    layers: uniformArray(head.layer.map((l) => new Vector4(l, 0, 0, 0))),
  }
}

/** 먼 단계가 쓰는 네모 한 장(-1~1). */
export const cardGeometry = () => {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
  // 재질의 한 갈래가 uv를 읽는다. 없으면 경고가 난다
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}
