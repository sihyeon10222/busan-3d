import { loadBin, loadJson } from '../../../shared/lib/loader'
import { decodeWalls, nearestFree, slide, type WallTile } from './wall-map'
import { decodeFloor, floorOf, tileAt, type FloorTile } from './floor-grid'

/** 이보다 높이 떠 있으면(m) 받지 않는다. 내려오는 데 몇 초가 걸리므로 땅에 닿기 전에 받아진다 */
const LOW = 260
/** 카메라에서 이만큼(m) 안에 걸치는 타일을 함께 쥔다. 달리기(11m/s)로 경계를 넘기 전에 다음 장이 받아진다 */
const REACH = 160
/** 쥐고 있는 타일 수. 한 장이 0.5MB다 */
const KEEP = 6
/** 벽 속이나 틈에서 걷기를 켰을 때 빈자리를 찾는 거리(m). 축대로 이어진 집들의 한가운데에서도 골목까지 닿을 만큼 */
const ESCAPE = 45

/** 이름으로 받는 파일을 최근에 쓴 KEEP개만 쥔다. */
class Shelf<T> {
  readonly held = new Map<string, T>()
  known = new Set<string>()
  private loading = new Map<string, Promise<void>>()

  constructor(private read: (id: string) => Promise<T>) {}

  get(id: string) {
    return this.held.get(id)
  }

  load(id: string): Promise<void> | void {
    const have = this.held.get(id)
    if (have) {
      // 넣은 차례가 곧 오래된 차례라, 쓰는 것을 뒤로 옮기면 앞의 것부터 버리면 된다
      this.held.delete(id)
      this.held.set(id, have)
      return
    }
    if (!this.known.has(id)) return
    const now = this.loading.get(id)
    if (now) return now
    const job = this.read(id)
      .then(
        (v) => {
          this.held.set(id, v)
          for (const old of this.held.keys()) if (this.held.size > KEEP) this.held.delete(old)
        },
        (e: unknown) => {
          this.known.delete(id)
          console.error('걷기 자료를 받지 못함', id, e)
        },
      )
      .finally(() => this.loading.delete(id))
    this.loading.set(id, job)
    return job
  }
}

/**
 * 화면에 그려지는 길과 지면의 높이(2m 격자). 도시의 지형 격자(8m)는 비탈에서 길과 1~3m 달라 눈높이가 길 밑으로 들어가거나 뜬다.
 * 땅 가까이 내려왔을 때 둘레의 타일만 받아 쥔다. 아직 받지 못했거나 물이면 null이라 부르는 쪽이 지형 격자를 쓴다.
 */
export class WalkFloor {
  private floors = new Shelf<FloorTile>(async (id) => decodeFloor(await loadBin(`walk/${id}.bin`)))
  /** 걷기를 막는 건물과 담(wall-map.ts). 자료가 없는 타일은 막지 않는다 */
  private walls = new Shelf<WallTile>(async (id) => {
    const c = await loadBin(`walk/w_${id}.bin`)
    return decodeWalls(c, (Number(id.slice(1, 3)) - 9) * 1000, (8 - Number(id.slice(5, 7))) * 1000)
  })
  private readonly listed: Promise<unknown>

  constructor(on = true, walls = true) {
    const list = (path: string, to: { known: Set<string> }) =>
      loadJson<string[]>(path).then(
        (l) => void (to.known = new Set(l)),
        () => undefined,
      )
    this.listed = Promise.all([on && list('walk/tiles.json', this.floors), walls && list('walk/walls.json', this.walls)])
  }

  at(x: number, z: number): number | null {
    const t = tileAt(x, z)
    const f = this.floors.get(t.id)
    return f ? floorOf(f, x - t.west, z - t.north) : null
  }

  /** from에서 to로 걸을 때 건물과 담에 막히지 않는 자리(x, z) */
  slide(from: { x: number; z: number }, to: { x: number; z: number }) {
    return slide([...this.walls.held.values()], [from.x, from.z], [to.x, to.z])
  }

  /** (x, z)가 막힌 자리면 가까운 빈자리, 아니면 그대로. 가까이에 없으면 null */
  free(x: number, z: number, ok?: (x: number, z: number) => boolean) {
    return nearestFree([...this.walls.held.values()], x, z, ESCAPE, ok)
  }

  /** 매 프레임 부른다. p = 지금 자리나 곧 갈 자리, height = 땅에서 잰 높이 */
  update(p: { x: number; z: number }, height: number) {
    if (height > LOW) return
    for (const id of this.around(p.x, p.z)) {
      void this.floors.load(id)
      void this.walls.load(id)
    }
  }

  /** (x, z)의 높이와 벽을 바로 읽을 수 있게 기다린다. 걷기 시작하거나 멈춘 화면에서 카메라를 옮길 때 쓴다 */
  async ready(x: number, z: number) {
    await this.listed
    await Promise.all([this.floors.load(tileAt(x, z).id), ...[...this.around(x, z)].map((id) => this.walls.load(id))])
  }

  private around(x: number, z: number) {
    const out = new Set([tileAt(x, z).id])
    for (const dx of [-REACH, REACH]) for (const dz of [-REACH, REACH]) out.add(tileAt(x + dx, z + dz).id)
    return out
  }
}
