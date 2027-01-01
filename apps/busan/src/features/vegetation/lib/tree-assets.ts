import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { loadBin, loadPixels, type Pixels } from '../../../shared/lib/loader'

export interface ViewRow {
  name: string
  /** 그림 한가운데의 높이(m) */
  center: number
  /** 그림 반쪽의 크기(m) */
  radius: number
  /** 수관의 평균색(선형) */
  color: [number, number, number]
}

/** scripts/web/make_trees.py가 구운 방향별 그림의 배치 */
export interface ViewSheet {
  tile: number
  az: number
  el: number[]
  rows: ViewRow[]
  /** 나무 종류 번호 -> 그림의 줄 */
  row: number[]
}

export interface TreeAssets {
  names: string[]
  near: BufferGeometry[]
  mid: BufferGeometry[]
  leaf: DataTexture
  sheet: DataTexture
  views: ViewSheet
}

/** 채널을 세로로 쌓은 회색 그림(밝기, 법선 x, 법선 y, 불투명도)을 RGBA 한 장으로 되돌린다. */
const unstack = (p: Pixels, anisotropy: number) => {
  const n = (p.width * p.height) / 4
  const out = new Uint8Array(n * 4)
  for (let c = 0; c < 4; c++) for (let i = 0, s = c * n * 4; i < n; i++) out[i * 4 + c] = p.pixels[s + i * 4]
  const t = new DataTexture(out, p.width, p.height / 4, RGBAFormat, UnsignedByteType)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = ClampToEdgeWrapping
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = anisotropy
  t.needsUpdate = true
  return dropPixels(t)
}

export const loadTreeAssets = async (): Promise<TreeAssets> => {
  const [bin, leaf, sheet] = await Promise.all([loadBin('vegetation/trees.bin'), loadPixels('vegetation/leaf.webp'), loadPixels('vegetation/views.webp')])
  const head = bin.head as unknown as {
    names: string[]
    views: ViewSheet
    lods: { kind: number; near: number; v0: number; vn: number; i0: number; n: number }[]
  }
  const { v_pos, v_nrm, v_uv, v_col, t_idx } = bin.data
  const near: BufferGeometry[] = []
  const mid: BufferGeometry[] = []
  for (const m of head.lods) {
    const g = new BufferGeometry()
    const pos = new Float32Array(m.vn * 3)
    const nrm = new Int8Array(m.vn * 4)
    for (let i = 0; i < m.vn; i++) {
      const o = (m.v0 + i) * 4
      for (let k = 0; k < 3; k++) pos[i * 3 + k] = v_pos[o + k] / 1000
      nrm.set((v_nrm as Int8Array).subarray(o, o + 3), i * 4)
      // 법선의 넷째 칸에는 바람에 흔들리는 정도를, 색의 넷째 칸에는 수관 속의 어두움을 싣는다
      nrm[i * 4 + 3] = Math.round((v_pos[o + 3] / 1000) * 127)
    }
    const col = new Uint8Array((v_col as Uint8Array).slice(m.v0 * 4, (m.v0 + m.vn) * 4))
    for (let i = 0; i < m.vn; i++) col[i * 4 + 3] = Math.max(0, v_nrm[(m.v0 + i) * 4 + 3]) * 2
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('normal', new BufferAttribute(nrm, 4, true))
    g.setAttribute('uv', new BufferAttribute((v_uv as Uint16Array).slice(m.v0 * 2, (m.v0 + m.vn) * 2), 2, true))
    g.setAttribute('tint', new BufferAttribute(col, 4, true))
    g.setIndex(new BufferAttribute((t_idx as Uint16Array).slice(m.i0, m.i0 + m.n), 1))
    ;(m.near ? near : mid)[m.kind] = g
  }
  return { names: head.names, near, mid, leaf: unstack(leaf, 4), sheet: unstack(sheet, 1), views: head.views }
}

/** 먼 단계가 쓰는 네모 한 장(-1~1). */
export const cardGeometry = () => {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}
