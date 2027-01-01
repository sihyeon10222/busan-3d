import { BufferAttribute, BufferGeometry } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'

const pick = (c: Container, start: number, count: number, position: BufferAttribute) => {
  const g = new BufferGeometry()
  g.setAttribute('position', position)
  g.setAttribute('normal', new BufferAttribute(c.data.k_nrm as Int8Array, 4, true))
  g.setAttribute('part', new BufferAttribute(c.data.k_col as Uint8Array, 4, true))
  g.setIndex(new BufferAttribute((c.data.k_idx as Uint16Array).slice(start, start + count), 1))
  return g
}

export interface ShipShape {
  name: string
  /** 원형의 길이와 폭 */
  base: [number, number]
  lods: BufferGeometry[]
}

export const buildShips = (c: Container): ShipShape[] => {
  const position = new BufferAttribute(c.data.k_pos as Float32Array, 3)
  const out = new Map<string, ShipShape>()
  for (const g of c.head.k_groups as { name: string; start: number; count: number; base: [number, number] }[]) {
    if (!out.has(g.name)) out.set(g.name, { name: g.name, base: g.base, lods: [] })
    out.get(g.name)!.lods.push(pick(c, g.start, g.count, position))
  }
  return [...out.values()]
}
