import type { Material } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { InstanceField, packTilt } from '../../../shared/scene/instance-field'
import { toProto } from './draw-distance'
import type { PropAssets } from './prop-assets'
import { BASE, STEP, emptyBlock } from './tile-points'
import { TileStream, type Later } from './tile-stream'

const LOAD = 2900

/** 방파제의 테트라포드와 해안의 큰 바위. */
export const createCoast = (bin: Container, assets: PropAssets, material: Material, later: Later) => {
  const kinds = bin.head.kinds as string[]
  const tiles = bin.head.tiles as Record<string, [number, number]>
  const field = new InstanceField(
    kinds.map((k) => (k.startsWith('rock') ? toProto(assets, k, 1) : toProto(assets, k))),
    material,
  )
  field.group.name = 'coast'
  const p = bin.data.k_pos as Uint16Array
  const rs = bin.data.k_rs as Uint16Array
  const col = bin.data.k_col as Uint8Array
  const tilt = bin.data.k_tilt as Int8Array
  return new TileStream(
    field,
    Object.keys(tiles),
    LOAD,
    (id, x0, z0) => {
      const [from, count] = tiles[id]
      const b = emptyBlock(count)
      for (let j = 0; j < count; j++) {
        const s = (from + j) * 4
        const o = j * 4
        const size = rs[(from + j) * 2 + 1] / 256
        b.proto[j] = p[s + 3]
        b.pos.set([p[s] * STEP + BASE[0] + x0, p[s + 1] * STEP + BASE[1], p[s + 2] * STEP + BASE[2] + z0, (rs[(from + j) * 2] / 65535) * 2 * Math.PI], o)
        b.scale.set([size, size, size, packTilt(-tilt[s], tilt[s + 1])], o)
        b.color.set(col.subarray(s, s + 3), o)
      }
      return b
    },
    later,
  )
}
