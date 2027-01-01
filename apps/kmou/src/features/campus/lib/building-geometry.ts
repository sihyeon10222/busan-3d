import { BufferAttribute, BufferGeometry } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'

/** 묶음의 정점 흐름 이름 -> three의 속성 이름과 정규화 여부(scripts/build_campus.py의 머리말) */
const STREAMS: Record<string, [string, boolean]> = {
  pos: ['position', false],
  nrm: ['normal', true],
  uv: ['uv', false],
  uv1: ['uv1', true],
  col: ['col', true],
  mat: ['mat', false],
  pan: ['pan', true],
}

/** 접두사(s 불투명, g 유리, e 빛나는 면)의 정점 흐름을 묶어 형상 하나를 만든다. 없으면 null */
export const buildGeometry = (c: Container, prefix: string) => {
  const idx = c.data[`${prefix}_idx`]
  if (!idx) return null
  const g = new BufferGeometry()
  for (const s of c.head.sections) {
    const [p, name] = s.name.split('_')
    if (p !== prefix || name === 'idx') continue
    const [attr, normalized] = STREAMS[name]
    g.setAttribute(attr, new BufferAttribute(c.data[s.name] as Uint8Array, s.comps, normalized))
  }
  g.setIndex(new BufferAttribute(idx, 1))
  g.computeBoundingSphere()
  g.computeBoundingBox()
  return g
}
