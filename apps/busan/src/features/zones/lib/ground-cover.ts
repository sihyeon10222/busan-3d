import { BufferAttribute, BufferGeometry, type Material, type PerspectiveCamera, type Texture } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { InstanceField, NO_TILT, type InstanceBlock, type Proto } from '../../../shared/scene/instance-field'
import { SWAY, createCoverMaterial, createCoverSolidMaterial, wind } from './cover-material'
import { sproutsAt, type DensityMap, type Mix, type Sprout } from './scatter'
import type { ZoneLight } from './zone-light'

/** 뿌리는 단위(m). 카메라에서 가까운 칸부터 한 프레임에 몇 칸씩만 만든다 */
const CHUNK = 16
const PER_FRAME = 3

interface CoverProto {
  name: string
  lods: { group: number; tris: number; until: number }[]
  sway: number
  solid?: boolean
}

/**
 * 땅을 덮는 식생(scripts/web/zone_cover.py). 자리가 정해진 것은 한꺼번에 올리고,
 * 밀도로 심는 것은 카메라 둘레의 칸만 만들었다가 멀어지면 버린다. 그림자는 드리우지 않는다.
 */
export class GroundCover {
  private field: InstanceField
  private map: DensityMap | null = null
  private made = new Set<string>()
  private reach: number
  private index: Map<number, [number, number]>

  constructor(c: Container, leaves: Texture, width: number, light: ZoneLight) {
    const protos = c.head.protos as CoverProto[]
    const leaf = createCoverMaterial(leaves, width, light)
    let solid: Material | null = null
    this.field = new InstanceField(
      protos.map((p): Proto => {
        const material = p.solid ? (solid ??= createCoverSolidMaterial(light)) : leaf
        return { name: `zone-cover-${p.name}`, lods: p.lods.map((l) => ({ geometry: geometryOf(c, l.group, p.sway), until: l.until, material })) }
      }),
      leaf,
      CHUNK,
      0,
    )
    this.index = new Map()
    this.reach = 0
    const pos = c.data.i_pos as Float32Array
    const n = pos.length / 4
    if (n) {
      const scale = c.data.i_scale as Float32Array
      const col = c.data.i_col as Uint8Array
      const b = block(n)
      b.proto.set(c.data.i_proto as Uint16Array)
      b.pos.set(pos)
      for (let i = 0; i < n; i++) {
        b.scale.set([scale[i * 3], scale[i * 3 + 1], scale[i * 3 + 2], NO_TILT], i * 4)
        b.color.set([col[i * 3], col[i * 3 + 1], col[i * 3 + 2], 255], i * 4)
      }
      this.field.add('placed', b)
    }
    if (c.data.d_mix) {
      const size = c.head.size as [number, number]
      const z = c.data.d_z as Uint16Array
      const base = c.head.base as number
      const mixes = c.head.mixes as Mix[]
      this.map = {
        origin: c.head.origin as [number, number],
        size,
        mixes,
        mix: c.data.d_mix as Uint8Array,
        amount: c.data.d_amount as Uint8Array,
        height: (i, j) => z[j * size[0] + i] / 100 + base,
      }
      this.reach = Math.max(...mixes.flatMap((m) => m.items.map((q) => Math.max(...protos[q.proto].lods.map((l) => l.until)))))
    }
  }

  get group() {
    return this.field.group
  }

  /** 밀도로 심는 칸이 아직 남았는지 */
  get busy() {
    return this.index.size > 0
  }

  update(camera: PerspectiveCamera, distance: number, dt: number) {
    this.field.distance = distance
    ;(wind.before as { value: number }).value = (wind.now as { value: number }).value
    ;(wind.now as { value: number }).value += dt
    if (this.map) this.grow(camera, distance)
    this.field.update(camera)
  }

  private grow(camera: PerspectiveCamera, distance: number) {
    const m = this.map!
    const eye = camera.position
    const r = this.reach * distance + CHUNK
    const [cx, cy] = [Math.floor(eye.x / CHUNK), Math.floor(-eye.z / CHUNK)]
    const span = Math.ceil(r / CHUNK)
    this.index.clear()
    const want: { key: string; i: number; j: number; d: number }[] = []
    if (eye.y < m.height(0, 0) + 400)
      for (let i = cx - span; i <= cx + span; i++)
        for (let j = cy - span; j <= cy + span; j++) {
          const d = Math.hypot((i + 0.5) * CHUNK - eye.x, (j + 0.5) * CHUNK + eye.z)
          const key = `${i}_${j}`
          if (d < r && !this.made.has(key) && this.planted(i, j)) want.push({ key, i, j, d })
        }
    want.sort((a, b) => a.d - b.d)
    for (const w of want.slice(0, PER_FRAME)) {
      this.made.add(w.key)
      this.field.add(w.key, this.sow(w.i, w.j))
    }
    want.slice(PER_FRAME).forEach((w, k) => this.index.set(k, [w.i, w.j]))
    for (const key of this.made) {
      const [i, j] = key.split('_').map(Number)
      if (Math.hypot((i + 0.5) * CHUNK - eye.x, (j + 0.5) * CHUNK + eye.z) < r + CHUNK * 2) continue
      this.made.delete(key)
      this.field.remove(key)
    }
  }

  /** 심을 것이 있는 칸인지. 격자 밖은 볼 것도 없다 */
  private planted(ci: number, cj: number) {
    const m = this.map!
    const [i, j] = [ci * CHUNK - m.origin[0], cj * CHUNK - m.origin[1]]
    if (i + CHUNK <= 0 || j + CHUNK <= 0 || i >= m.size[0] || j >= m.size[1]) return false
    for (let b = Math.max(0, j); b < Math.min(m.size[1], j + CHUNK); b += 2)
      for (let a = Math.max(0, i); a < Math.min(m.size[0], i + CHUNK); a += 2) if (m.mix[b * m.size[0] + a]) return true
    return false
  }

  private sow(ci: number, cj: number): InstanceBlock {
    const m = this.map!
    const list: Sprout[] = []
    for (let b = 0; b < CHUNK; b++) for (let a = 0; a < CHUNK; a++) sproutsAt(m, ci * CHUNK + a - m.origin[0], cj * CHUNK + b - m.origin[1], list)
    const out = block(list.length)
    list.forEach((s, i) => {
      out.proto[i] = s.proto
      out.pos.set([s.x, s.z, -s.y, s.yaw], i * 4)
      out.scale.set([s.scale, s.scale, s.scale, NO_TILT], i * 4)
      out.color.set([...s.color.map((v) => Math.sqrt(v) * 255), 255], i * 4)
    })
    return out
  }
}

const block = (count: number): InstanceBlock => ({
  count,
  proto: new Uint16Array(count),
  pos: new Float32Array(count * 4),
  scale: new Float32Array(count * 4),
  color: new Uint8Array(count * 4),
})

/** 원형 한 단계의 정점만 골라 형상을 만든다. */
const geometryOf = (c: Container, group: number, sway: number) => {
  const { start, count } = (c.head.m_groups as { start: number; count: number }[])[group]
  const idx = (c.data.m_idx as Uint32Array).subarray(start, start + count)
  const from = [...new Set(idx)]
  const at = new Map(from.map((v, i) => [v, i]))
  const pick = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array>(a: T, n: number, out: T) => {
    from.forEach((v, i) => out.set(a.subarray(v * n, v * n + n) as never, i * n))
    return out
  }
  const n = from.length
  const g = new BufferGeometry()
  const par = pick(c.data.m_par as Uint8Array, 4, new Uint8Array(n * 4))
  for (let i = 0; i < n; i++) par[i * 4 + 2] = Math.min(255, (sway / SWAY) * 255)
  g.setAttribute('position', new BufferAttribute(pick(c.data.m_pos as Float32Array, 3, new Float32Array(n * 3)), 3))
  g.setAttribute('normal', new BufferAttribute(pick(c.data.m_nrm as Int8Array, 4, new Int8Array(n * 4)), 4, true))
  g.setAttribute('uv', new BufferAttribute(pick(c.data.m_uv as Uint16Array, 2, new Uint16Array(n * 2)), 2, true))
  g.setAttribute('col', new BufferAttribute(pick(c.data.m_col as Uint8Array, 4, new Uint8Array(n * 4)), 4, true))
  g.setAttribute('par', new BufferAttribute(par, 4, true))
  g.setIndex(Array.from(idx, (v) => at.get(v)!))
  return g
}
