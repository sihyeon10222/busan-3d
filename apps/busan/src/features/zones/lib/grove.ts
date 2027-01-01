import { BufferAttribute, BufferGeometry, Group, type PerspectiveCamera, type Texture } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { InstanceField, type InstanceBlock, type Proto } from '../../../shared/scene/instance-field'
import { createGroveLeafMaterial, createGroveWoodMaterial } from './grove-material'
import type { ZoneLight } from './zone-light'

interface Lod {
  group: number
  tris: number
  until: number
}
interface Tree {
  name: string
  leaf: Lod[]
  wood: Lod[]
}

/** 뿌리는 칸(m). 단계는 칸마다 정해지므로 작을수록 눈앞의 나무만 자세하다 */
const CELL = 18
/** 그림자를 드리우는 거리(m)와 그 형상(잎의 넷째 단계) */
const CAST = 90
const CAST_LOD = 3

/** 태종대의 숲(scripts/web/zone_tj_grove.py). 원형 여덟 가지를 4천 그루 놓는다. */
export class Grove {
  readonly group = new Group()
  private fields: InstanceField[]
  readonly count: number

  constructor(c: Container, map: Texture, width: number, light: ZoneLight) {
    const trees = c.head.trees as Tree[]
    const leaf = createGroveLeafMaterial(map, width, light)
    const shade = createGroveLeafMaterial(map, width, light, true)
    const wood = createGroveWoodMaterial(light)
    const shapes = new Map<number, BufferGeometry>()
    const shape = (g: number) => shapes.get(g) ?? shapes.set(g, geometryOf(c, g)).get(g)!
    const protos = (kind: 'leaf' | 'wood'): Proto[] =>
      trees.map((t) => ({ name: `zone-grove-${kind}-${t.name}`, lods: t[kind].map((l) => ({ geometry: shape(l.group), until: l.until })) }))
    this.fields = [
      new InstanceField(protos('leaf'), leaf, CELL, 0),
      new InstanceField(protos('wood'), wood, CELL, 0),
      new InstanceField(
        trees.map((t) => ({ name: `zone-grove-shade-${t.name}`, lods: [{ geometry: shape(t.leaf[CAST_LOD].group), until: CAST, cast: true }] })),
        shade,
        CELL * 2,
        70,
      ),
    ]
    const col = c.data.i_col as Uint8Array
    const n = col.length / 3
    this.count = n
    const color = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) color.set([col[i * 3], col[i * 3 + 1], col[i * 3 + 2], 255], i * 4)
    const block: InstanceBlock = {
      count: n,
      proto: c.data.i_proto as Uint16Array,
      pos: c.data.i_pos as Float32Array,
      scale: c.data.i_scale as Float32Array,
      color,
    }
    for (const f of this.fields) {
      f.add('grove', block)
      // 잎은 뒤를 가리는 땅과 바위를 먼저 그린 다음에 그려야 비탈 너머의 숲이 깊이 검사에서 걸러진다
      for (const m of f.group.children) m.renderOrder = 2
      this.group.add(f.group)
    }
  }

  update(camera: PerspectiveCamera, distance: number) {
    for (const f of this.fields) {
      f.distance = distance
      f.update(camera)
    }
  }
}

/** 원형 한 단계의 정점만 골라 형상을 만든다. */
const geometryOf = (c: Container, group: number) => {
  const { start, count } = (c.head.m_groups as { start: number; count: number }[])[group]
  const idx = (c.data.m_idx as Uint32Array).subarray(start, start + count)
  const at = new Map<number, number>()
  const index = Array.from(idx, (v) => at.get(v) ?? at.set(v, at.size).get(v)!)
  const from = [...at.keys()]
  const pick = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array>(a: T, n: number, out: T) => {
    from.forEach((v, i) => out.set(a.subarray(v * n, v * n + n) as never, i * n))
    return out
  }
  const n = from.length
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pick(c.data.m_pos as Float32Array, 3, new Float32Array(n * 3)), 3))
  g.setAttribute('normal', new BufferAttribute(pick(c.data.m_nrm as Int8Array, 4, new Int8Array(n * 4)), 4, true))
  g.setAttribute('uv', new BufferAttribute(pick(c.data.m_uv as Uint16Array, 2, new Uint16Array(n * 2)), 2, true))
  g.setAttribute('col', new BufferAttribute(pick(c.data.m_col as Uint8Array, 4, new Uint8Array(n * 4)), 4, true))
  g.setIndex(index)
  return g
}
