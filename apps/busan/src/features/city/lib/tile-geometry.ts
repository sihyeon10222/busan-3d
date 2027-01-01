import { BufferAttribute, BufferGeometry, Box3, Sphere, Vector3 } from 'three/webgpu'
import type { Container, SectionArray } from '../../../shared/lib/container'

/** scripts/web/webfmt.py의 양자화 규약과 같은 값이어야 한다. */
export const SPAN = 65535 * 0.02
export const OFFSET = new Vector3(-150, -60, -1160)

export interface DrawGroup {
  /** 0 외벽, 1 지붕·테두리, 2 간판 */
  kind: number
  geometry: BufferGeometry
}

const attributeNames: Record<string, string> = { pos: 'position', nrm: 'normal', uvw: 'uvw', wall: 'wall', acc: 'acc', misc: 'misc' }

const toAttribute = (a: SectionArray, comps: number) => new BufferAttribute(a as Uint8Array, comps, true)

const setBounds = (g: BufferGeometry, min: Vector3, max: Vector3) => {
  // 정점은 0~1로 양자화되어 있고 mesh.scale이 SPAN이다
  g.boundingBox = new Box3(min.sub(OFFSET).divideScalar(SPAN), max.sub(OFFSET).divideScalar(SPAN))
  g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere())
}

/** 접두사(b, r, g, c, w)에 해당하는 정점 흐름을 묶어 그리기 묶음별 형상을 만든다. */
export const buildGeometries = (c: Container, prefix: string): DrawGroup[] => {
  const idx = c.data[`${prefix}_idx`]
  if (!idx) return []
  const attrs = c.head.sections
    .filter((s) => s.name.startsWith(`${prefix}_`) && s.name !== `${prefix}_idx`)
    .map((s) => [attributeNames[s.name.slice(2)], toAttribute(c.data[s.name], s.comps)] as const)
  const index = new BufferAttribute(idx, 1)
  const groups = (c.head[`${prefix}_groups`] as { kind: number; start: number; count: number; min: number[]; max: number[] }[] | undefined) ?? [
    {
      kind: 0,
      start: 0,
      count: idx.length,
      min: bounds(c.data[`${prefix}_pos`] as Uint16Array, Math.min),
      max: bounds(c.data[`${prefix}_pos`] as Uint16Array, Math.max),
    },
  ]
  return groups.map((q) => {
    const g = new BufferGeometry()
    for (const [name, a] of attrs) g.setAttribute(name, a)
    // 도로는 위치의 네 번째 값에 노면 종류가 들어 있다. three가 position을 세 칸으로 등록하므로 같은 버퍼를 다른 이름으로도 묶는다
    if (prefix === 'r') g.setAttribute('surface', g.getAttribute('position'))
    g.setIndex(index)
    g.setDrawRange(q.start, q.count)
    setBounds(g, new Vector3(...q.min), new Vector3(...q.max))
    return { kind: q.kind, geometry: g }
  })
}

function bounds(p: Uint16Array, pick: (a: number, b: number) => number) {
  const low = pick(0, 1) === 0
  const m = [0, 0, 0]
  for (let k = 0; k < 3; k++) {
    let v = p[k]
    if (low) for (let i = k; i < p.length; i += 4) v = p[i] < v ? p[i] : v
    else for (let i = k; i < p.length; i += 4) v = p[i] > v ? p[i] : v
    m[k] = v
  }
  return [m[0] * 0.02 + OFFSET.x, m[1] * 0.02 + OFFSET.y, m[2] * 0.02 + OFFSET.z]
}
