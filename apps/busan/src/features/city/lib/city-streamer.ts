import {
  Box3,
  DataArrayTexture,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type Material,
  type Vector3,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { device } from '../../../shared/lib/device'
import { dropBin, hasSmall, isKept, keepBin, urgently, loadBin, loadJson, loadPixels, pendingLoads } from '../../../shared/lib/loader'
import { Pace, nextFrame } from '../../../shared/lib/pace'
import { cover } from '../../../shared/scene/cover-test'
import { discard, dropPixels } from '../../../shared/scene/release-uploaded'
import { warmUp } from '../../../shared/scene/warm-up'
import { tidyMarks } from './tidy-marks'
import { tileAt } from './floor-grid'
import { createPlate } from './base-plate'
import { GroundData } from './ground-data'
import type { GroundDecals } from './ground-decals'
import { foldLoneNames } from './sign-boards'
import type { SignData } from './sign-data'
import { OFFSET, SPAN, buildGeometries } from './tile-geometry'

export type Lod = 'a' | 'c' | 'd'
type ShowTile = (id: string, lod: Lod, data: Container, root: Group) => void
export interface CityMaterials {
  building: [Material, Material, Material]
  road: Material
  groundNear: Material
  groundFar: Material
  canopy: Material
  water: Material
  /** 도시 범위 밖 띠 타일의 지면(ring). 지면 그림의 층이 없다 */
  ring: Material
  /** 바닥의 작은 것(맨홀, 노면 그림). 없으면 그리지 않는다 */
  decals?: GroundDecals | null
  /** 간판마다의 기록. 상세 단계의 간판 메시에 층을 빌려준다 */
  signs?: SignData
}

export interface TileIndex {
  /** 타일 이름 -> 있는 단계와 삼각형 수 */
  tiles: Record<string, { lods: string; land: boolean; ring?: boolean }>
}

const RANK: Record<Lod, number> = { a: 0, c: 1, d: 2 }
/** 타일마다 따로 받는 작은 지면 그림(ground/<타일>_s.webp)의 한 변 */
const FAR_FILE = 256
/**
 * 첫 화면이 열리기 전에는 이 거리(m) 안의 타일만 중간 단계까지 받고 나머지는 가장 먼 단계로 채운다.
 * 가까운 것까지 먼 단계로 열면 열린 직후 눈앞의 건물이 통째로 바뀐다
 */
const OPENING_RING = 1500
/**
 * 시야 밖이어도 제 단계를 지키는 거리(m)에서 실시간 그림자가 닿는 거리를 뺀 값. 화면 밖의 건물도 화면 안에 그림자를 드리운다.
 * 그림자가 없는 기기는 돌아볼 때 바로 앞 블록만 지키면 된다
 */
const keepRing = () => (device.shadow.cascades ? 600 : 250)
/** 곧 갈 자리가 이보다 멀면(m) 투어의 앞서 부르기가 아니라 장소로 옮겨 가는 중이다 */
const JUMP = 1000
/** 이만큼(ms) 화면 언저리에도 들지 않은 타일은 메모리에서 내려놓는다(leanTiles). 두리번거릴 때마다 버리고 다시 만들지 않을 만큼 둔다 */
const PARK = 12_000
/**
 * 휴대폰 단계가 거리에 서 있을 때(땅에서 LOW m 아래), 이만큼(ms) 화면에 나오지 않은 타일은 가장 먼 단계로 낮춘다.
 * 화면 언저리에 있어 내려놓지는 않지만 골목에서는 대부분 앞 건물에 가려 보이지 않는다. 돌아보면 먼 단계가 먼저 나오고 곧 제 단계가 된다
 */
const REST = 3000
/** 그때 화면 언저리에도 없거나 앞 건물에 가려진 타일을 내려놓기까지(ms). 거리에서 열면 가려졌는지 알기 전에 백 장 넘게 올라가 가장 많이 쥔다 */
const PARK_LOW = 4000
const LOW = 70
/** 거리에서는 중간 단계가 닿는 거리를 이만큼 줄인다. 눈높이에서 1.4km 너머는 지붕이 보이지 않아 먼 단계와 다르지 않다 */
const LOW_REACH = 0.7
/** 뒤에서 미리 받아 두는 먼 단계 파일의 동시 요청 수 */
const KEEPERS = 3
/** 한 프레임에 타일 형상을 만드는 시간(ms) */
const BUDGET = 5
/**
 * 한 프레임에 새로 올리는 타일 정점(바이트). 고개를 돌리면 처음 보는 타일 수십 장이 한 프레임에 올라가(78MB, 버퍼 900개) 0.5초씩 멈췄다.
 * 가까운 것부터 나눠 켠다. 먼 타일이 몇 프레임 늦게 나오는 쪽이 멈추는 것보다 낫다
 */
const UPLOAD = 6e6
/** 옮겨 가는 길에서 볼 타일을 뒤에서 함께 올려 두는 수와 크기(바이트). 준비는 warm-up.ts가 프레임마다 나눠 한다 */
const SCOUTS = { count: 12, bytes: 30e6 }
/** 이동 중에 이 시간(초) 안에 볼 타일이 비어 있으면 이동을 늦춘다 */
const SOON = 0.45
/** 한 프레임에 옛 타일을 버리는 시간(ms) */
const CLEANING = 2

interface Tile {
  id: string
  x: number
  z: number
  lods: string
  land: boolean
  ring: boolean
  farLayer: number
  nearLayer: number
  data?: Container
  shown?: Lod
  group?: Group
  /** 지금 있어야 할 단계. null이면 화면 언저리에 없어 아무것도 쥐지 않는다(leanTiles) */
  wanted: Lod | null
  /** 정점의 크기(바이트)와, 올려 두었거나 이번 프레임에 올리기로 했는지 */
  bytes: number
  sent: boolean
  /** 화면 밖에서 단계를 바꿔, 새 형상이 올라갈 때까지 대신 보여 줄 옛 형상 */
  prior?: Group
  /** 보이지 않게 올리는 중(warm-up.ts). 끝날 때까지 메시가 꺼져 있다 */
  warming?: boolean
  /** 아무 형상도 없을 때 까는 낮은 판(base-plate.ts). 처음 필요할 때 만든다. 바다뿐이면 null */
  base?: Mesh | null
  /** 그림자를 드리우는지(leanTiles). 묶음이 바뀌면 다시 정한다 */
  casting?: boolean
  /** 마지막으로 화면 언저리에 있던 때(ms)와, 화면에 들어 가려지지 않았던 때 */
  seen: number
  looked: number
  loading?: Lod
  distance: number
  /** 옮겨 가는 곳의 둘레라 시야와 상관없이 받는 타일 */
  ahead?: boolean
  /** 구역이 제 몫의 땅을 잘라 낸 판의 폴더. 있으면 거리와 상관없이 그 판의 a단계를 쓴다 */
  variant?: string
  /** 먼 단계 파일을 압축된 채로 받아 두었거나 받는 중 */
  kept?: boolean
}

const groundArray = (size: number, layers: number) => {
  const t = new DataArrayTexture(new Uint8Array(size * size * 4 * layers), size, size, layers)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.colorSpace = SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  return t
}

/** 타일이 화면에 드는지(has), 가장자리에 있는지(edge), 고개를 조금 돌리면 들 것인지(soon). app/view-readiness.ts가 준다 */
export interface Sight {
  has(id: string): boolean
  /** 화면 가장자리에서 몇 도 안에 있는지. 다음에 다시 살필 때까지 화면에 걸칠 수 있는 것 */
  edge(id: string): boolean
  soon(id: string): boolean
}

/** 실시간 그림자가 닿는 거리(m). 단 수마다 다르다(engine의 sun-shadow.ts) */
const shadowReach = () => (device.shadow.cascades ? [110, 320, 700][device.shadow.cascades - 1] : 0)
/** 앞 건물에 가려진 타일을 감추기 시작하는 거리(m)에서 그림자가 닿는 거리를 뺀 값. 모퉁이를 돌 때 바로 앞 블록이 늦게 나오지 않을 만큼 둔다 */
const COVER_FROM = 150
/** 타일의 상자 위에 더 얹는 높이(m). 나무처럼 다른 기능이 타일에 세운 것까지 담는다 */
const HEADROOM = 15

/** 카메라 둘레의 타일을 거리에 따라 세 단계로 불러오고 갈아 끼운다. */
export class CityStreamer {
  readonly group = new Group()
  /** 지면 그림의 크기와 층 수는 기기 단계가 정한다(shared/lib/device.ts). 가장 높은 단계가 1024 x 20층, 256이다 */
  private size = { ...device.ground }
  readonly near = groundArray(this.size.nearSize, this.size.nearLayers)
  /**
   * 가까운 타일의 분류·거리 그림(ground-data.ts). 층 번호와 층 수는 near와 같다.
   * 처음에는 빈 것(1화소)을 두고 load-city가 기기 단계와 주소에 맞는 것으로 바꿔 끼운다. 여기서 제 크기로 만들면 84MB를 두 번 잡는다
   */
  nearData = new GroundData(this.size.nearLayers, 'off')
  readonly far: DataArrayTexture
  /** 각 단계가 닿는 거리(m) */
  range = { a: 950, c: 5200 }
  /** 첫 화면이 열리기 전이면 true. 보이는 타일만, 먼 단계부터 받는다. 열리면 settle()을 부른다 */
  opening = false
  private listeners: { show: ShowTile; gone?: (id: string, lod: Lod) => void }[] = []
  private tiles: Tile[] = []
  private freeNear = Array.from({ length: device.ground.nearLayers }, (_, i) => i)
  private inflight = 0
  private materials?: CityMaterials
  /** 갈아 끼울 타일이 화면에 나오지 않은 채 정점과 그리기 기록을 올리는 곳(shared/scene/warm-up.ts) */
  private staging = new Group()
  private pace = new Pace(BUDGET)
  private cleaning = new Pace(CLEANING)
  private sight?: Sight
  private keeping = 0
  /** 화면에 드는데 아직 차례가 오지 않은 타일의 수 */
  private unsent = 0
  maxInflight = 8
  /**
   * 느린 통신에서 장소로 옮겨 가는 동안(구역이 늦으면 닿은 뒤에도) 먼저 받을 자리. 그 자리의 타일을 제 단계로 맨 먼저 받고, 나머지는 빈자리만 메운다.
   * 둘레의 타일까지 함께 올리면 10MB 넘게 나눠 쓰느라 도착할 거리가 그만큼 늦는다
   */
  first: { x: number; z: number } | null = null

  /** 옮겨 가는 길에서 볼 타일과 그때까지 남은 시간(초). app/view-readiness.ts가 준다 */
  private route: ReadonlyMap<string, number> = new Map()
  private now = 0
  /** 휴대폰 단계가 거리에 서 있는지 */
  private low = false
  private plain: Promise<Set<string>> = Promise.resolve(new Set())
  /** 먼 지면에 지금 쓰는 재질. 식생 기능이 숲 색을 덧칠한 것으로 바꿔 끼운다 */
  private paint?: Material
  /** 빈자리에 낮은 판을 깔지 */
  plates = true
  /** 휴대폰 단계가 거리에서 보이지 않는 타일을 낮추고 일찍 내려놓을지 */
  rests = true
  /** 지형의 높이. 판을 깔고 거리에 서 있는지 가리는 데 쓴다 */
  terrainAt?: (x: number, z: number) => number

  constructor(index: TileIndex) {
    let layer = 0
    for (const [id, t] of Object.entries(index.tiles)) {
      const x = (Number(id.slice(1, 3)) - 9) * 1000
      const y = (Number(id.slice(5, 7)) - 9) * 1000
      this.tiles.push({
        id,
        x,
        z: -y,
        lods: t.lods,
        land: t.land,
        ring: !!t.ring,
        farLayer: t.land ? layer++ : -1,
        nearLayer: -1,
        wanted: 'd',
        bytes: 0,
        sent: false,
        seen: 0,
        looked: 0,
        distance: 1e9,
      })
    }
    // 땅 타일이 늘어 층 수가 장치의 한도를 넘으면 이 그림이 만들어지지 않고 지면 전체가 그려지지 않는다
    if (layer > device.limits.arrayLayers) console.error(`먼 지면 그림 ${layer}층이 장치의 배열 한도 ${device.limits.arrayLayers}층을 넘음`)
    this.far = groundArray(this.size.farSize, Math.max(1, layer))
    if (device.zones.compact)
      this.plain = loadJson<string[]>('zones/plain.json').then(
        (l) => new Set(l),
        () => new Set(),
      )
    this.staging.name = 'staging'
    this.group.add(this.staging)
  }

  /** (x, z)를 덮는 타일의 가까운 지면 그림이 든 층. 없으면 -1 */
  nearLayerAt(x: number, z: number) {
    const id = tileAt(x, z).id
    return this.tiles.find((t) => t.nearLayer >= 0 && t.id === id)?.nearLayer ?? -1
  }

  use(materials: CityMaterials) {
    this.materials = materials
  }

  /** 타일이 켜지고 꺼지는 것을 듣는다. 이미 켜진 타일은 바로 알려 준다. */
  listen(show: ShowTile, gone?: (id: string, lod: Lod) => void) {
    this.listeners.push({ show, gone })
    for (const t of this.tiles) if (t.shown && t.data && t.group) show(t.id, t.shown, t.data, t.group)
  }

  /** 모든 타일의 작은 지면 그림을 한 배열에 채운다(처음 한 번). */
  async loadFarGround() {
    const data = this.far.image.data as Uint8Array
    const size = this.size.farSize
    // 한 장에 깔아 둔 판이 있으면 그것을 받는다. 요청 242개가 하나로 준다
    const sheet = FAR_FILE / size
    if (!hasSmall('ground/far.webp', sheet) || !(await this.loadFarSheet(data, size, sheet)))
      await Promise.all(
        this.tiles
          .filter((t) => t.land)
          .map(async (t) => {
            const p = await loadPixels(`ground/${t.id}_s.webp`, size).catch(() => null)
            if (!p) return
            data.set(p.pixels, t.farLayer * size * size * 4)
          }),
      )
    this.far.needsUpdate = true
    dropPixels(this.far)
  }

  /** 모든 땅 타일의 작은 지면 그림을 깔아 둔 한 장(tools/small-data.py)에서 층을 채운다. 타일 목록이 달라졌으면 쓰지 않는다. */
  private async loadFarSheet(data: Uint8Array, size: number, k: number) {
    try {
      const [at, sheet] = await Promise.all([
        loadJson<{ size: number; cols: number; tiles: string[] }>(`small/${k}/ground/far.json`),
        loadPixels(`small/${k}/ground/far.webp`, { shrink: 1 }),
      ])
      const land = this.tiles.filter((t) => t.land)
      if (at.size !== size || at.tiles.length !== land.length || land.some((t) => at.tiles[t.farLayer] !== t.id)) return false
      const row = size * 4
      for (const t of land) {
        const x = (t.farLayer % at.cols) * size
        const y = Math.floor(t.farLayer / at.cols) * size
        for (let r = 0; r < size; r++) {
          const from = ((y + r) * sheet.width + x) * 4
          data.set(sheet.pixels.subarray(from, from + row), (t.farLayer * size + r) * row)
        }
      }
      return true
    } catch {
      return false
    }
  }

  get busy() {
    return this.inflight + pendingLoads() + this.unsent
  }

  /** 첫 화면이 열렸다. 이제부터 카메라 둘레의 타일을 제 단계로 올리고 보이지 않던 타일도 받는다. */
  settle() {
    this.opening = false
  }

  stats() {
    const n = { a: 0, c: 0, d: 0 }
    for (const t of this.tiles) if (t.shown) n[t.shown]++
    return { ...n, inflight: this.inflight }
  }

  /**
   * 화면 언저리에 없는 타일은 아끼는 기기에서 쥐지 않는다. 화면에 든 적이 없는 타일의 정점은 GPU에 올라가지도, 버려지지도 않은 채
   * JS 힙에 남고(도시 전체의 먼 단계가 170MB), 한 번 본 타일은 GPU에 쌓인다. 다시 볼 때는 쥐고 있는 압축본(keepBin)에서 바로 푼다
   */
  private wants(t: Tile, now: number): Lod | null {
    if (!t.lods) return 'd'
    if (!device.leanTiles || t.variant || !this.outOfSight(t)) {
      t.seen = now
      // 빈자리는 이미 받아 둔 먼 단계로 먼저 메운다
      if (device.leanTiles && !this.opening && !t.shown && !t.variant && (isKept(this.farPath(t)) || (this.route.has(t.id) && t.lods.includes('d')))) return 'd'
      return this.pickLod(t)
    }
    return t.shown && now - t.seen < (this.low ? PARK_LOW : PARK) ? t.shown : null
  }

  private farPath(t: Tile) {
    return `tiles/${t.id}_d.bin`
  }

  private pickLod(t: Tile): Lod {
    if (t.variant) return 'a'
    const has = (l: Lod) => t.lods.includes(l)
    // 경계에서 왔다 갔다 하지 않게 지금 단계는 12% 더 멀리까지 유지한다
    const keep = (l: Lod) => (t.shown === l ? 1.12 : 1)
    const finest = RANK[this.finest(t)]
    if (finest <= RANK.a && has('a') && t.distance < this.range.a * keep('a')) return 'a'
    if (finest <= RANK.c && has('c') && t.distance < this.range.c * (this.low ? LOW_REACH : 1) * keep('c')) return 'c'
    return has('d') ? 'd' : has('c') ? 'c' : 'a'
  }

  /** 화면에 들지 않고 가까운 고리 밖에 있는 타일인지. 가까운 타일은 그림자와 돌아볼 때를 위해 보이는 것으로 친다 */
  private outOfSight(t: Tile) {
    if (!this.sight || t.ahead || this.route.has(t.id) || t.distance <= keepRing() + shadowReach()) return false
    if (this.opening) return !this.sight.has(t.id)
    return !this.sight.soon(t.id) || cover.hidden(t.id)
  }

  /** 거리와 상관없이 이 타일에 지금 허락되는 가장 자세한 단계. */
  private finest(t: Tile): Lod {
    if (this.low && t.distance > keepRing() && this.now - t.looked > REST) return 'd'
    return this.opening ? (t.distance < OPENING_RING ? 'c' : 'd') : 'a'
  }

  /**
   * 매 프레임 부른다. ahead = 곧 갈 자리(이동·투어), sight = 화면에 드는 타일인지. now는 performance.now()의 시각이다.
   * 떠나는 자리와 갈 자리를 함께 봐서 이동 중에 출발지가 먼저 거칠어지지 않는다.
   */
  update(eye: Vector3, ahead: Vector3 = eye, sight?: Sight, now = performance.now(), route: ReadonlyMap<string, number> = new Map()) {
    this.route = route
    this.now = now
    this.low = this.rests && device.leanTiles && device.zones.compact && !route.size && eye.y - (this.terrainAt?.(eye.x, eye.z) ?? 0) < LOW
    const away = (t: Tile, p: Vector3) => Math.hypot(Math.max(t.x - p.x, 0, p.x - t.x - 1000), Math.max(t.z - 1000 - p.z, 0, p.z - t.z), Math.max(0, p.y - 60))
    this.sight = sight
    // 멀리 옮겨 가는 중이면 도착해서 볼 방향을 모른다. 그 둘레는 시야와 상관없이 받아 둔다
    const jumping = ahead !== eye && ahead.distanceTo(eye) > JUMP
    for (const t of this.tiles) {
      const there = ahead === eye ? Infinity : away(t, ahead)
      t.distance = Math.min(away(t, eye), there)
      // 길을 알면 도착해서 볼 타일도 안다. 모를 때만 둘레를 모두 받는다
      t.ahead = jumping && !route.size && there < this.range.c
      if (!sight || t.ahead || (sight.edge(t.id) && !cover.hidden(t.id))) t.looked = now
      t.wanted = this.wants(t, now)
      if (!t.wanted && t.shown && !t.loading) this.park(t)
      // 앞 건물에 가려진 타일은 그리지 않는다. 가려진 건물도 화면 안에 그림자를 드리우므로 그림자가 닿는 거리 밖에서만 한다
      // 아끼는 기기에서는 고개를 돌릴 때를 위해 쥔 화면 밖의 먼 타일이 그림자까지 드리우지 않게 한다. 그곳의 그늘은 구운 그늘이 맡는다
      if (t.group && device.leanTiles) this.cast(t, t.distance <= keepRing() + shadowReach() || !sight || sight.has(t.id))
      if (t.group) t.group.visible = t.variant !== undefined || t.distance < COVER_FROM + shadowReach() || !cover.hidden(t.id)
    }
    this.sendSome()
    this.fillGaps()
    this.materials?.signs?.share(eye)
    const order = (t: Tile) => {
      const later = route.get(t.id)
      return t.distance * (1 + RANK[t.wanted!] * 0.2) + (!sight || sight.has(t.id) ? 0 : later === undefined ? 1e5 : 3000 + later * 3000)
    }
    const todo = this.tiles
      .filter((t) => t.lods && t.wanted && !t.loading && (t.shown !== t.wanted || this.blurry(t)))
      // 첫 화면이 열리기 전에는 보이지 않는 타일을 받지 않는다(시야 밖을 제 단계로 쥐는 기기도 같다)
      .filter((t) => !(this.opening && this.outOfSight(t)))
      // 옮겨 가는 동안에는 이미 받은 먼 단계를 먼저 올린다. 그 전에 자세한 단계로 바꾸면 더 큰 것을 기다리느라 빈자리가 길어진다
      .filter((t) => !(route.has(t.id) && t.shown && !t.sent && !t.prior))
      .sort((p, q) => (p.shown ? 1 : 0) - (q.shown ? 1 : 0) || order(p) - order(q))
    const lead = this.first && tileAt(this.first.x, this.first.z).id
    const list = lead ? todo.filter((t) => t.id === lead || !t.shown).sort((p, q) => (p.id === lead ? 0 : 1) - (q.id === lead ? 0 : 1)) : todo
    for (const t of list) {
      // 도착할 자리의 타일은 차례를 기다리지 않고, 구역 하나가 줄 세운 백여 개의 앞에 선다
      if (t.id === lead) {
        void urgently(() => (t.shown === t.wanted ? this.sharpen(t) : this.load(t, t.wanted!)))
        continue
      }
      if (this.inflight >= this.maxInflight) break
      void (t.shown === t.wanted ? this.sharpen(t) : this.load(t, t.wanted!))
    }
    if (device.leanTiles && !this.opening && !this.inflight && !lead) this.keepFar()
  }

  /** 처음 보는 타일을 가까운 것부터 조금씩 켠다. 옮겨 가는 길의 타일과, 메모리가 넉넉한 기기에서는 화면 언저리의 것까지 보기 전에 올려 둔다. */
  private sendSome() {
    const { sight, route } = this
    const waiting = this.tiles.filter((t) => t.group && !t.sent)
    this.unsent = 0
    if (!waiting.length) return
    // 화면에 들거나, 화면 밖에서 화면 안에 그림자를 드리우는 것이 먼저다
    const needed = (t: Tile) => !sight || sight.edge(t.id) || t.distance < shadowReach()
    waiting.sort((p, q) => (needed(p) ? 0 : 1) - (needed(q) ? 0 : 1) || (route.get(p.id) ?? 99) - (route.get(q.id) ?? 99) || p.distance - q.distance)
    // 첫 화면이 열리기 전에는 멈칫해도 보이지 않는다
    let room = this.opening || !sight ? Infinity : UPLOAD
    for (const t of waiting) {
      const now = needed(t)
      if (now && room > 0 && t.group!.visible) {
        room -= t.bytes
        t.sent = true
        continue
      }
      // 켜 둔 채로 두면 절두체에 걸치는 순간 한꺼번에 올라간다
      if (now && t.group!.visible) this.unsent++
      t.group!.visible = false
    }
    if (this.opening || room < UPLOAD) return
    if (route.size) {
      // 길에서 볼 차례대로 여럿을 함께 올린다. 한 프레임에 하는 일은 warm-up.ts가 묶는다
      const busy = this.tiles.filter((t) => t.warming)
      let bytes = busy.reduce((n, t) => n + t.bytes, 0)
      let count = busy.length
      for (const t of waiting) {
        if (count >= SCOUTS.count || bytes >= SCOUTS.bytes) break
        if (t.sent || t.loading || !route.has(t.id)) continue
        count++
        bytes += t.bytes
        this.warm(t)
      }
      return
    }
    if (device.leanTiles || this.tiles.some((t) => t.warming)) return
    const next = waiting.find((t) => !t.sent && !t.loading && sight?.soon(t.id) && !cover.hidden(t.id))
    if (next) this.warm(next)
  }

  /** 화면에 나오지 않은 채 올린다. 준비하는 동안에는 다른 단계로 바꾸지 않는다. */
  private warm(t: Tile) {
    t.group!.visible = true
    t.sent = t.warming = true
    t.loading = t.shown
    void warmUp(t.group!).then((reveal) => {
      reveal()
      t.warming = false
      t.loading = undefined
    })
  }

  /** 지금 제 형상이 그려지는지 */
  private drawn(t: Tile) {
    return !!t.group && t.sent && !t.warming
  }

  /** 제 형상이 아직 없는 자리를 옛 형상이나 낮은 판으로 메운다. 바다가 드러나는 프레임이 없게 하는 마지막 그물이다. */
  private fillGaps() {
    for (const t of this.tiles) {
      const drawn = this.drawn(t)
      if (t.prior) {
        // 떠나온 곳의 타일은 새 형상이 화면에 들 일이 없어 옛 형상이 끝없이 쌓인다. 간판 기록의 층까지 쥐고 있어 눈앞의 간판에서 글자가 사라졌다
        if (drawn || this.outOfSight(t)) this.dropPrior(t)
        else t.prior.visible = !cover.hidden(t.id)
      }
      if (!t.land) continue
      const bare = !drawn && !t.prior && !this.opening && !!this.sight?.edge(t.id) && !cover.hidden(t.id)
      if (bare && this.plates && t.base === undefined && this.terrainAt && this.materials) {
        t.base = createPlate(t, this.paint ?? this.materials.groundFar, this.terrainAt)
        if (t.base) this.group.add(t.base)
      }
      if (t.base) t.base.visible = bare
    }
  }

  /** (x, z)를 덮는 타일에 아직 길과 가게가 없는지. 가장 자세한 단계가 그려지면 거짓이다 */
  bareAt(x: number, z: number) {
    const { id } = tileAt(x, z)
    const t = this.tiles.find((q) => q.id === id)
    return !!t?.land && t.lods.includes('a') && !(t.shown === 'a' && this.drawn(t))
  }

  private dropPrior(t: Tile) {
    this.group.remove(t.prior!)
    void discard(t.prior!, this.cleaning)
    t.prior = undefined
  }

  /** 옮겨 가는 길에서 곧 볼 자리가 비어 있는지. 참이면 이동을 늦춘다(app/camera-director.ts) */
  get gapAhead() {
    return this.tiles.some((t) => t.land && !t.prior && !this.drawn(t) && (this.route.get(t.id) ?? Infinity) < SOON && !cover.hidden(t.id))
  }

  /** 할 일이 없을 때 먼 단계 파일을 가까운 것부터 받아 압축된 채로 쥔다. 돌아볼 때 빈자리가 한두 프레임에 메워진다. */
  private keepFar() {
    if (this.keeping >= KEEPERS) return
    const next = this.tiles.filter((t) => t.lods.includes('d') && !t.kept).sort((p, q) => p.distance - q.distance)
    for (const t of next.slice(0, KEEPERS - this.keeping)) {
      t.kept = true
      this.keeping++
      void keepBin(this.farPath(t))
        .catch(() => undefined)
        .finally(() => this.keeping--)
    }
  }

  /** 화면에서 내린다. GPU 버퍼도 함께 돌려준다. */
  private park(t: Tile) {
    const { group, shown } = t
    this.group.remove(group!)
    void discard(group!, this.cleaning)
    if (t.prior) this.dropPrior(t)
    if (t.nearLayer >= 0) this.freeNear.push(t.nearLayer)
    t.nearLayer = -1
    t.group = t.shown = t.data = undefined
    t.sent = false
    for (const l of this.listeners) l.gone?.(t.id, shown!)
  }

  /** 이동 중에 층이 모자라 작은 지면 그림을 쓴 채로 남은 가까운 타일 */
  private blurry(t: Tile) {
    return t.shown === 'a' && t.land && t.nearLayer < 0 && this.freeNear.length > 0
  }

  private async sharpen(t: Tile) {
    // 같은 프레임의 앞 타일이 마지막 층을 가져갔을 수 있다
    const layer = this.freeNear.pop()
    if (layer === undefined) return
    t.loading = 'a'
    this.inflight++
    try {
      const g = t.group
      await this.fillNear(t, layer)
      if (t.group !== g || !g) throw new Error('그사이 타일이 바뀜')
      t.nearLayer = layer
      for (const m of g.children as Mesh[]) {
        if (m.material !== this.materials!.groundFar) continue
        m.material = this.materials!.groundNear
        m.userData.layer = layer
      }
    } catch {
      this.freeNear.push(layer)
    } finally {
      t.loading = undefined
      this.inflight--
    }
  }

  private async fillNear(t: Tile, layer: number, first = false) {
    const size = this.size.nearSize
    const [px] = await Promise.all([loadPixels(`ground/${t.id}.webp`, size), this.nearData.fill(t.id, layer, first)])
    ;(this.near.image.data as Uint8Array).set(px.pixels, layer * size * size * 4)
    this.near.addLayerUpdate(layer)
    this.near.needsUpdate = true
  }

  /** 휴대폰 단계는 구역에서 먼 창턱과 난간을 뺀 판(scripts/web/zone_plain.py)이 있으면 그것을 쓴다. 판은 거리와 상관없이 가장 자세한 단계라 통째로 GPU에 남는다 */
  private async variantPath(id: string, folder: string) {
    const light = (await this.plain).has(`${folder.replace('zones/', '')}/${id}`)
    return `${folder}/${id}_${light ? 'p' : 'a'}.bin`
  }

  /** 곧 바꿀 판을 미리 받아 둔다. 구역을 다 만든 뒤에야 받기 시작하면 느린 통신에서 3~5초가 더 든다 */
  async primeVariant(ids: string[], folder: string) {
    // 도착할 자리의 타일을 먼저 받는 중이면 그 뒤에 선다
    while (this.first && this.bareAt(this.first.x, this.first.z)) await nextFrame()
    await Promise.allSettled(ids.map((id) => this.variantPath(id, folder).then(keepBin)))
  }

  private async fetchVariant(id: string, folder: string) {
    const path = await this.variantPath(id, folder)
    const c = await loadBin(path)
    dropBin(path)
    return c
  }

  private async fetch(t: Tile, lod: Lod) {
    const layer = lod === 'a' && t.land ? (this.freeNear.pop() ?? -1) : -1
    try {
      const [c] = await Promise.all([
        t.variant ? this.fetchVariant(t.id, t.variant) : loadBin(`tiles/${t.id}_${lod}.bin`),
        layer >= 0 ? this.fillNear(t, layer, !!this.first && tileAt(this.first.x, this.first.z).id === t.id) : null,
      ])
      if (lod === 'a') await tidyMarks(c)
      return { c, layer }
    } catch (e) {
      if (layer >= 0) this.freeNear.push(layer)
      throw e
    }
  }

  private async load(t: Tile, lod: Lod) {
    t.loading = lod
    this.inflight++
    try {
      const { c, layer } = await this.fetch(t, lod)
      const g = new Group()
      // 아끼는 기기에서 화면 밖의 타일을 낮출 때도 나눠 준비한다. 옛것을 대신 쥐고 있으면 낮춘 보람이 없다.
      // 처음 나오는 타일은 빈자리를 빨리 메우고, 단계를 바꾸는 타일은 옛것을 둔 채 나눠 준비한다.
      // 화면 밖의 먼 타일까지 올려 두면 정점이 0.5GB 늘어, 그쪽은 화면에 들 때 올라가게 둔다
      const staged = !!t.shown && (lod === 'a' || !!this.sight?.has(t.id) || this.route.has(t.id) || (device.leanTiles && RANK[lod] > RANK[t.shown]))
      if (staged) (await this.stage(t, lod, c, layer, g))()
      else
        for (const add of this.parts(t, lod, c, layer, g)) {
          if (!this.opening && this.pace.spent) await this.pace.rest()
          add()
        }
      this.swap(t, lod, g, c, layer, !staged)
      t.sent = staged
    } catch (e) {
      console.error('타일을 불러오지 못함', t.id, lod, e)
      t.lods = t.lods.replace(lod, '')
    } finally {
      t.loading = undefined
      this.inflight--
    }
  }

  /**
   * 여러 타일을 한 프레임에 다른 판으로 바꾸고 그 프레임에 then을 부른다. folder가 null이면 일반판으로 되돌린다.
   * ready는 모두 준비된 뒤, 바꾸기 직전에 기다릴 일이다.
   * 구역의 정밀 형상과 도시 타일이 겹치거나 비는 프레임이 없어야 하므로 모두 준비된 뒤에 바꾼다.
   */
  async setVariant(ids: string[], folder: string | null, then: () => void, ready?: () => Promise<void>) {
    const list = this.tiles.filter((t) => ids.includes(t.id))
    const before = list.map((t) => t.variant)
    for (const t of list) t.variant = folder ?? undefined
    while (list.some((t) => t.loading)) await nextFrame()
    const lods = list.map((t) => this.pickLod(t))
    list.forEach((t, i) => (t.loading = lods[i]))
    this.inflight++
    try {
      const got = await Promise.all(list.map((t, i) => this.fetch(t, lods[i])))
      const built = list.map(() => new Group())
      const reveal = await Promise.all(list.map((t, i) => this.stage(t, lods[i], got[i].c, got[i].layer, built[i])))
      await ready?.()
      for (const show of reveal) show()
      list.forEach((t, i) => {
        this.swap(t, lods[i], built[i], got[i].c, got[i].layer)
        t.sent = true
      })
      then()
    } catch (e) {
      list.forEach((t, i) => (t.variant = before[i]))
      console.error('타일 판을 바꾸지 못함', folder, e)
    } finally {
      for (const t of list) t.loading = undefined
      this.inflight--
    }
  }

  /** 타일을 여러 프레임에 나눠 만들어 화면에 나오지 않은 채 올려 둔다. 돌려준 함수를 부르면 그 프레임부터 보인다. */
  private async stage(t: Tile, lod: Lod, c: Container, layer: number, g: Group) {
    for (const add of this.parts(t, lod, c, layer, g)) {
      if (this.pace.spent) await this.pace.rest()
      add()
    }
    this.staging.add(g)
    return warmUp(g)
  }

  /** 타일 묶음 g를 채우는 일들. 하나가 몇 ms씩 걸린다. */
  private parts(t: Tile, lod: Lod, c: Container, layer: number, g: Group) {
    const m = this.materials!
    g.name = `${t.id}_${lod}`
    if (t.variant) foldLoneNames(c)
    const add = (prefix: string, material: (kind: number) => Material, cast: boolean, order = 0) => {
      for (const q of buildGeometries(c, prefix)) {
        const mesh = new Mesh(q.geometry, material(q.kind))
        mesh.scale.setScalar(SPAN)
        mesh.position.set(t.x + OFFSET.x, OFFSET.y, t.z + OFFSET.z)
        mesh.castShadow = mesh.userData.cast = cast
        mesh.receiveShadow = true
        mesh.renderOrder = order
        mesh.userData.layer = prefix === 'g' && layer >= 0 ? layer : t.farLayer
        if (prefix === 'b' && q.kind === 2) m.signs?.attach(mesh, c)
        mesh.userData.ground = prefix === 'g'
        mesh.matrixAutoUpdate = false
        mesh.updateMatrix()
        g.add(mesh)
      }
    }
    return [
      () => add('b', (k) => m.building[k], lod !== 'd'),
      () => add('r', () => m.road, false, 1),
      () => lod === 'a' && m.decals?.add(g, c, t.x, t.z),
      () => add('g', () => (t.ring ? m.ring : layer >= 0 ? m.groundNear : m.groundFar), false, 2),
      () => add('c', () => m.canopy, lod === 'a'),
      () => add('w', () => m.water, false, 2),
    ]
  }

  private cast(t: Tile, on: boolean) {
    if (t.casting === on) return
    t.casting = on
    for (const m of t.group!.children) m.castShadow = on && !!m.userData.cast
  }

  /** 가려졌는지 물을 상자를 알린다. 단계가 바뀌면 높이가 조금 달라진다. */
  private watch(t: Tile, g: Group) {
    const box = new Box3()
    for (const m of g.children as Mesh[]) if (m.geometry.boundingBox) box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrix))
    if (box.isEmpty()) return
    box.max.y += HEADROOM
    cover.watch(t.id, box)
  }

  /** later = 새 형상이 아직 올라가지 않았다. 이미 올라가 있던 옛 형상은 그때까지 남겨 빈자리를 메운다 */
  private swap(t: Tile, lod: Lod, g: Group, c: Container, layer: number, later = false) {
    this.group.add(g)
    this.watch(t, g)
    const old = t.group
    const oldLayer = t.nearLayer
    const oldLod = t.shown
    t.group = g
    t.casting = undefined
    t.shown = lod
    t.nearLayer = layer
    if (old) {
      if (later && this.drawn(t)) {
        if (t.prior) this.dropPrior(t)
        t.prior = old
        // 가까운 지면 그림의 층은 다른 타일이 곧 쓴다
        for (const m of old.children as Mesh[]) {
          m.castShadow = false
          if (m.material !== this.materials!.groundNear) continue
          m.material = this.materials!.groundFar
          m.userData.layer = t.farLayer
        }
      } else {
        this.group.remove(old)
        void discard(old, this.cleaning)
      }
      if (oldLayer >= 0) this.freeNear.push(oldLayer)
      for (const l of this.listeners) l.gone?.(t.id, oldLod!)
    }
    t.bytes = Object.values(c.data).reduce((n, a) => n + a.byteLength, 0)
    // 정점은 GPU에 올라갔으니 부품 점처럼 다른 기능이 쓸 구획만 남긴다
    t.data = { head: c.head, data: Object.fromEntries(Object.entries(c.data).filter(([k]) => /^[pl]_/.test(k))) }
    for (const l of this.listeners) l.show(t.id, lod, t.data, g)
    if (lod !== 'a' && t.land) this.paint = (g.children as Mesh[]).find((m) => m.userData.ground)?.material as Material
  }
}
