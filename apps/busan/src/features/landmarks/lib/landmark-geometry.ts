import { Box3, BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three/webgpu'
import type { Container, SectionArray } from '../../../shared/lib/container'

/** scripts/web/export_landmarks.py의 그리기 묶음 번호와 같은 순서. */
export const GROUP = { facade: 0, curtain: 1, surface: 2, glass: 3, foam: 4, thin: 5, rock: 6, small: 7 } as const

export interface ChunkInfo {
  /** 조각 원점(세계 좌표 m) */
  o: [number, number, number]
  /** 위치 한 칸의 크기(m) */
  step: number
  min: [number, number, number]
  max: [number, number, number]
  /** 파일 안의 조각 번호 */
  i: number
}

export interface ChunkPart {
  group: number
  geometry: BufferGeometry
}

const NAMES: Record<string, string> = { pos: 'position', nrm: 'normal' }

const toAttribute = (a: SectionArray, comps: number) => new BufferAttribute(a as Uint8Array, comps, true)

/** 조각 하나를 그리기 묶음별 형상으로 바꾼다. 정점은 0~1이고 mesh.scale이 step * 65535이다. */
export const buildChunk = (c: Container, info: ChunkInfo): ChunkPart[] => {
  const out: ChunkPart[] = []
  const span = info.step * 65535
  const origin = new Vector3(...info.o)
  const box = new Box3(new Vector3(...info.min).sub(origin).divideScalar(span), new Vector3(...info.max).sub(origin).divideScalar(span))
  for (const s of ['w', 's', 't']) {
    const p = `${info.i}${s}`
    const idx = c.data[`${p}_idx`]
    if (!idx) continue
    const attrs = c.head.sections
      .filter((q) => q.name.startsWith(`${p}_`) && !q.name.endsWith('_idx'))
      .map((q) => {
        const name = q.name.slice(p.length + 1)
        return [NAMES[name] ?? name, toAttribute(c.data[q.name], q.comps)] as const
      })
    const index = new BufferAttribute(idx, 1)
    for (const g of c.head[`${p}_groups`] as { kind: number; start: number; count: number }[]) {
      const geometry = new BufferGeometry()
      for (const [name, a] of attrs) geometry.setAttribute(name, a)
      geometry.setIndex(index)
      geometry.setDrawRange(g.start, g.count)
      geometry.boundingBox = box
      geometry.boundingSphere = box.getBoundingSphere(new Sphere())
      out.push({ group: g.kind, geometry })
    }
  }
  return out
}
