import type { Clearing } from '../../../shared/lib/feature'
import { loadBin } from '../../../shared/lib/loader'
import { speciesAt } from '../../city'
import { splitByClearings } from './clearing-split'
import { CHUNK, forestKinds, holds, plantChunk, type DensityMap, type ForestKinds, type Part } from './forest-layout'
import { FAR, tileOrigin, type TreeBlock } from './tree-block'

/** 나무를 심어 두는 거리(m). 덮개가 없는 나무는 먼 단계의 그림이 다 옅어질 때까지 있어야 한다 */
const LONE = FAR.lone.at + FAR.lone.band
const REACH: Record<Part, number> = { dense: 1450, lone: LONE, scrub: FAR.bush.at + FAR.bush.band, rows: LONE }
const PARTS = Object.keys(REACH) as Part[]

interface Sink {
  add(id: string, b: TreeBlock): void
  remove(id: string): void
}

/** 카메라 둘레에만 숲을 심는다. 밀도 그림(타일마다 256칸)만 받아 조각(125m)마다 같은 씨앗으로 나무 자리를 만든다. */
export class Forest {
  private density = new Map<string, DensityMap | 'loading'>()
  private chunks = new Set<string>()
  private kinds: ForestKinds
  private queue: { key: string; cx: number; cz: number; d: number; part: Part }[] = []
  private last = { x: 1e9, z: 1e9 }
  private loading = 0
  /** 구역 이름 -> 그 구역이 켜지면 비켜 줄 나무(조각별). 켜고 끌 때 다시 심지 않으려고 들고 있는다 */
  private yielding = new Map<string, Map<string, TreeBlock>>()
  private shown = new Set<string>()

  constructor(
    private tiles: Set<string>,
    private size: number,
    names: string[],
    private groundAt: (x: number, z: number) => number,
    private sink: Sink,
    private quality = 1,
    private clearings: Clearing[] = [],
    /** 덤불을 심는 몫(0~1). 기기 단계가 정한다 */
    private brush = 1,
  ) {
    this.kinds = forestKinds(names, speciesAt)
    for (const c of clearings) if (c.zone) this.yielding.set(c.zone, new Map())
  }

  /** 화질 칸이 바뀌면 심는 거리를 다시 잡는다. 이미 심은 조각은 그대로 두고 멀어진 것만 걷는다. */
  setQuality(quality: number) {
    if (quality === this.quality) return
    this.quality = quality
    this.last = { x: 1e9, z: 1e9 }
  }

  get busy() {
    return this.loading > 0 || this.queue.length > 0
  }

  /** 빈터를 가진 구역들 */
  get zones() {
    return [...this.yielding.keys()]
  }

  /** 구역이 화면에 나타나거나 사라진 프레임에 부른다. 그 구역이 나무를 따로 세우는 자리의 숲을 비우거나 되돌린다. */
  setZone(zone: string, on: boolean) {
    if (this.shown.has(zone) === on) return
    if (on) this.shown.add(zone)
    else this.shown.delete(zone)
    for (const [key, b] of this.yielding.get(zone) ?? []) {
      if (on) this.sink.remove(`${key}@${zone}`)
      else this.sink.add(`${key}@${zone}`, b)
    }
  }

  update(x: number, z: number, budget = 3) {
    if (Math.hypot(x - this.last.x, z - this.last.z) > 60) {
      this.last = { x, z }
      this.request(x, z)
      this.plan(x, z)
    }
    const until = performance.now() + budget
    while (this.queue.length && performance.now() < until) {
      const q = this.queue.shift()!
      this.chunks.add(q.key)
      const tile = this.tileAt(q.cx, q.cz)
      const b = tile && plantChunk(tile, q.cx, q.cz, this.kinds, this.groundAt, q.part, this.brush)
      if (b) this.place(q.key, b, q.cx, q.cz)
    }
  }

  private place(key: string, b: TreeBlock, cx: number, cz: number) {
    const close = this.clearings.filter((c) => Math.hypot(c.x - (cx + 0.5) * CHUNK, c.z - (cz + 0.5) * CHUNK) < CHUNK + c.reach + c.radius)
    const s = splitByClearings(b, close)
    if (s.stay) this.sink.add(key, s.stay)
    for (const [zone, trees] of s.yield) {
      this.yielding.get(zone)!.set(key, trees)
      if (!this.shown.has(zone)) this.sink.add(`${key}@${zone}`, trees)
    }
  }

  private lift(key: string) {
    this.chunks.delete(key)
    this.sink.remove(key)
    for (const [zone, held] of this.yielding) if (held.delete(key)) this.sink.remove(`${key}@${zone}`)
  }

  private request(x: number, z: number) {
    const reach = Math.max(...Object.values(REACH)) * this.quality
    for (const id of this.tiles) {
      const o = tileOrigin(id)
      const d = Math.hypot(Math.max(o.x - x, 0, x - o.x - 1000), Math.max(o.z - 1000 - z, 0, z - o.z))
      if (d > reach + 300 || this.density.has(id)) continue
      this.density.set(id, 'loading')
      this.loading++
      void loadBin(`vegetation/f_${id}.bin`)
        .then((c) =>
          this.density.set(id, {
            id,
            size: this.size,
            map: c.data.density as Uint8Array,
            scrub: c.data.scrub as Uint8Array | undefined,
            rows: c.data.rows as Uint16Array | undefined,
          }),
        )
        .catch(() => this.tiles.delete(id))
        .finally(() => {
          this.loading--
          this.last = { x: 1e9, z: 1e9 }
        })
    }
  }

  private plan(x: number, z: number) {
    const near = (cx: number, cz: number) => Math.hypot((cx + 0.5) * CHUNK - x, (cz + 0.5) * CHUNK - z)
    for (const key of this.chunks) {
      const [part, cx, cz] = key.split('_')
      if (near(Number(cx), Number(cz)) > REACH[part as Part] * this.quality + 250) this.lift(key)
    }
    this.queue = []
    const c0 = Math.floor(x / CHUNK)
    const c1 = Math.floor(z / CHUNK)
    for (const part of PARTS) {
      const reach = REACH[part] * this.quality
      const r = Math.ceil(reach / CHUNK)
      for (let cx = c0 - r; cx <= c0 + r; cx++) {
        for (let cz = c1 - r; cz <= c1 + r; cz++) {
          const d = near(cx, cz)
          const key = `${part}_${cx}_${cz}`
          if (d >= reach || this.chunks.has(key)) continue
          const tile = this.tileAt(cx, cz)
          if (!tile) continue
          if (holds(tile, cx, cz, part)) this.queue.push({ key, cx, cz, d, part })
          // 빈 조각도 심은 것으로 적어 두어 움직일 때마다 다시 훑지 않는다
          else this.chunks.add(key)
        }
      }
    }
    this.queue.sort((a, b) => a.d - b.d)
  }

  /** 조각이 든 타일(1000 = 125 x 8이라 조각은 타일 경계를 넘지 않는다)의 밀도 */
  private tileAt(cx: number, cz: number): DensityMap | null {
    const i = Math.floor(cx / 8) + 9
    const j = 9 - Math.floor(cz / 8) - 1
    const id = `x${String(i).padStart(2, '0')}_y${String(j).padStart(2, '0')}`
    const map = this.density.get(id)
    return map && map !== 'loading' ? map : null
  }
}
