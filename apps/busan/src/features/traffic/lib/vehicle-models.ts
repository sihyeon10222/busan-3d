import { BufferAttribute, BufferGeometry, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { shrinkOf } from '../../../shared/lib/device'
import { shrinkLayers } from '../../../shared/lib/shrink-layers'
import { dropPixels } from '../../../shared/scene/release-uploaded'

/** scripts/web/traffic_models.py의 KIND. 정점 법선의 네 번째 값에 들어 있다 */
export const KIND = { plain: 0, body: 1, glass: 2, head: 3, tail: 4, wheel: 5, sign: 6, led: 7, plate: 8, inst: 9 } as const

export interface VehicleModel {
  name: string
  /** 길이, 폭, 높이(m) */
  size: [number, number, number]
  /** 원점에서 차 길이의 가운데까지(m) */
  mid: number
  /** 바퀴 축의 x와 반지름 */
  wheels: [number, number][]
  /** 0 = 바로 곁, 1 = 길 건너, 2 = 한 블록, 3 = 먼 상자, 4 = 하늘에서 볼 때의 상자 두 개 */
  lods: BufferGeometry[]
}

/** 원형의 정점은 모두 한 버퍼를 나눠 쓰고 단계마다 색인만 다르다. */
export const buildModels = (c: Container): { models: VehicleModel[]; masks: DataArrayTexture } => {
  const attributes = {
    position: new BufferAttribute(c.data.m_pos as Float32Array, 3),
    normal: new BufferAttribute(c.data.m_nrm as Int8Array, 4, true),
    uv: new BufferAttribute(c.data.m_uv as Uint16Array, 2, true),
    col: new BufferAttribute(c.data.m_col as Uint8Array, 4, true),
    par: new BufferAttribute(c.data.m_par as Uint8Array, 4, true),
  }
  const index = c.data.m_idx as Uint32Array
  const groups = c.head.m_groups as { name: string; lod: number; start: number; count: number }[]
  const models = (c.head.cars as Omit<VehicleModel, 'lods'>[]).map((m) => ({
    ...m,
    lods: groups
      .filter((g) => g.name === m.name)
      .sort((a, b) => a.lod - b.lod)
      .map((g) => {
        const geo = new BufferGeometry()
        for (const [k, a] of Object.entries(attributes)) geo.setAttribute(k, a)
        // normal의 네 번째 값은 three가 버리므로 같은 버퍼를 다른 이름으로 한 번 더 단다
        geo.setAttribute('surface', attributes.normal)
        geo.setIndex(new BufferAttribute(index.slice(g.start, g.start + g.count), 1))
        return geo
      }),
  }))
  const [count, width, height] = c.head.layers as number[]
  const k = shrinkOf('traffic/models.bin')
  const masks = new DataArrayTexture(
    shrinkLayers(c.data.masks as Uint8Array, width, height, count, k) as Uint8Array<ArrayBuffer>,
    Math.floor(width / k),
    Math.floor(height / k),
    count,
  )
  masks.format = RGBAFormat
  masks.type = UnsignedByteType
  masks.generateMipmaps = true
  masks.minFilter = LinearMipmapLinearFilter
  masks.magFilter = LinearFilter
  masks.anisotropy = 8
  masks.userData = { plates: (c.head.plates as number | undefined) ?? 1 }
  masks.needsUpdate = true
  return { models, masks: dropPixels(masks) }
}
