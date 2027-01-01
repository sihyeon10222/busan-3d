import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3, type Material, type PerspectiveCamera } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'

/** 상자에서 눈까지의 가장 먼 거리(m) */
export const farthest = (b: Box3, e: Vector3) =>
  Math.hypot(Math.max(e.x - b.min.x, b.max.x - e.x), Math.max(e.y - b.min.y, b.max.y - e.y), Math.max(e.z - b.min.z, b.max.z - e.z))

/** 칸 하나의 한 단계(scripts/web/zone_tj_rock.py의 r_groups) */
interface Part {
  o: [number, number, number]
  lod: number
  chunk: number
  start: number
  count: number
  min: [number, number, number]
  max: [number, number, number]
}

interface Chunk {
  box: Box3
  lods: Mesh[]
  now: number
}

const TAN = Math.tan((34 * Math.PI) / 180)

/** 거리 d에서 그릴 단계. 경계에서 왔다 갔다 하지 않게 지금 단계는 8% 더 멀리까지 지킨다 */
export const lodAt = (d: number, until: number[], count: number, now: number) => {
  const k = until.findIndex((u, i) => d < u * (i >= now && now >= 0 ? 1.08 : 1))
  return k < 0 || k >= count ? count - 1 : k
}

/** 칸마다 거리에 맞는 단계 하나만 켠다. 모든 단계가 정점 한 벌을 함께 쓴다. */
export class LodChunks {
  readonly group = new Group()
  private chunks: Chunk[] = []

  /**
   * until: 단계마다 이 거리(m)까지 그린다. 마지막 단계는 끝까지 그린다.
   * fade: 멀리서 다른 것으로 넘어갈 때의 재질과 넘어가는 거리. 화소를 버리는 재질은 비싸므로 그 거리에 걸친 칸에만 쓴다
   */
  constructor(
    c: Container,
    private material: Material,
    private until: number[],
    name: string,
    private fade?: { material: Material; from(): number; to(): number },
  ) {
    const attr = (k: string, n: number) => new BufferAttribute(c.data[k] as Uint8Array, n, true)
    const pos = attr('r_pos', 4)
    const nrm = attr('r_nrm', 4)
    const col = attr('r_col', 4)
    const index = new BufferAttribute(c.data.r_idx, 1)
    const span = (c.head.step as number) * 65535
    for (const q of c.head.r_groups as Part[]) {
      const g = new BufferGeometry()
      const o = new Vector3(...q.o)
      g.setAttribute('position', pos)
      g.setAttribute('surface', pos)
      g.setAttribute('extra', nrm)
      g.setAttribute('col', col)
      g.setIndex(index)
      g.setDrawRange(q.start, q.count)
      const box = new Box3(new Vector3(...q.min), new Vector3(...q.max))
      g.boundingBox = new Box3(box.min.clone().sub(o).divideScalar(span), box.max.clone().sub(o).divideScalar(span))
      g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere())
      const m = new Mesh(g, q.lod === 0 || !fade ? material : fade.material)
      m.name = `${name}-${q.lod}`
      m.position.copy(o)
      m.scale.setScalar(span)
      m.matrixAutoUpdate = false
      m.updateMatrix()
      m.receiveShadow = true
      m.visible = false
      this.group.add(m)
      const k = (this.chunks[q.chunk] ??= { box, lods: [], now: -1 })
      k.lods[q.lod] = m
    }
  }

  update(camera: PerspectiveCamera, distance: number) {
    // 당겨 찍으면 그만큼 고운 단계가 필요하다
    const zoom = (TAN / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect)) * distance
    const from = this.fade?.from() ?? Infinity
    const end = this.fade?.to() ?? Infinity
    for (const c of this.chunks) {
      const away = c.box.distanceToPoint(camera.position)
      const k = away > end ? -1 : lodAt(away / Math.max(0.5, zoom), this.until, c.lods.length, c.now)
      if (k >= 0 && this.fade) c.lods[k].material = farthest(c.box, camera.position) > from ? this.fade.material : this.material
      if (k === c.now) continue
      c.lods.forEach((m, i) => (m.visible = i === k))
      c.now = k
    }
  }
}
