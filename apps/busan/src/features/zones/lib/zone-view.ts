import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
  type Material,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import type { CityContext } from '../../../shared/lib/feature'
import { device } from '../../../shared/lib/device'
import { loadBin, loadJson, loadPixels } from '../../../shared/lib/loader'
import { Pace } from '../../../shared/lib/pace'
import { discard, dropPixels } from '../../../shared/scene/release-uploaded'
import { uploadTextures, warmUp } from '../../../shared/scene/warm-up'
import { buildBlock, groupsIn, mergeGroup } from './blocks'
import { GroundCover } from './ground-cover'
import type { MaterialShelf } from './materials'
import { CELL as NEAR, NearCells } from './near-cells'
import { reach } from './gate'
import { WalkMap } from './walk'
import { WindowCards } from './window-cards'
import { WindowFrames } from './window-frames'
import { onlyBeside } from './near-parts'
import { createWireMaterial, leafTexture } from './prop-materials'
import type { SignLook } from './picture-material'
import type { SiteExtra, SiteModule } from './sites'
import type { ZoneLook } from './zone-light'
import { ZoneProps } from './zone-props'
import { patient } from './patient'

export interface ZoneInfo {
  zone: string
  bounds: [number, number, number, number]
  box: [number, number, number, number]
  tiles: string[]
  outline: [number, number][]
  pictures: number
  far: [number, number, number][]
  near: [number, number, number][]
  ground: [number, number, number][]
  wires: [number, number, number][]
  /** 간판 색의 채도와 발광. 없으면 광안리의 값 */
  sign?: SignLook | null
  look?: ZoneLook | null
  /** 땅을 덮는 식생(cover.bin)이 있는지 */
  cover?: boolean
}

interface NearCell {
  x: number
  y: number
  state: 'idle' | 'loading' | 'ready' | 'failed'
  group?: Group
  props: Mesh[]
  level: 0 | 1
}

const TAN = Math.tan((34 * Math.PI) / 180)
/** 한 프레임에 형상을 만드는 시간(ms). 화면이 열리기 전에는 넉넉히 쓴다 */
const BUDGET = 5
const HURRY = 60
/** 구역이 이만큼(m) 안에 있으면 바뀌는 것이 눈앞에서 보인다 */
const EYEFUL = 60
/** 한 프레임에 떠난 칸을 버리는 시간(ms) */
const CLEANING = 2
/** 물의 반사 그림이 담는 층(sea/lib/mirror.ts)과 그 그림이 건너뛰는 재질. 이름의 약속은 docs/web/zones.md에 있다 */
const MIRROR = 7
const UNREFLECTED = /ground|road|sand|water|decal|window|frame|foam/

/** 건물의 그림자만 드리우는 껍데기. 화면에는 아무것도 쓰지 않는다. */
const shadowShell = (c: Container) => {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(c.data.s_pos, 3))
  g.setIndex(new BufferAttribute(c.data.s_idx, 1))
  const material = new MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false, side: DoubleSide })
  material.name = 'zone-shadow-frame'
  const m = new Mesh(g, material)
  m.name = 'zone-shadow'
  m.castShadow = true
  return m
}

/** 구역 하나의 형상을 부르고 거리에 따라 가까운 칸을 켠다. */
export class ZoneView {
  readonly root = new Group()
  private cells: NearCell[]
  private mask: NearCells
  private files: Set<string>
  private frames!: WindowFrames
  /** 자료를 받아 두고 차례를 기다리는 칸의 일 */
  private queue: { cell: NearCell; run: () => Promise<void> }[] = []
  private building = false
  /** 멈춘 화면(freeze)을 찍을 때는 멈칫해도 되니 몰아서 한다 */
  private still: boolean
  private pace: Pace
  private cleaning = new Pace(CLEANING)
  /** 반사 층의 셰이더까지 준비한 재질. 가까운 칸은 정점 형식이 달라 따로 센다 */
  private reflected = { far: new Set<string>(), near: new Set<string>() }
  private gone = false
  /** 가까운 부품을 더하는 거리(m). 화각 68도 기준이고 당겨 찍으면 그만큼 멀어진다 */
  range = 54
  loaded = false
  /** 도시 타일과 자리를 바꿔 화면에 나와 있는지 */
  live = false
  /** 도시 타일과 자리를 바꾸는 중인 일의 수 */
  private switching = 0
  walkMap!: WalkMap
  private props!: ZoneProps
  private cover: GroundCover | null = null
  private extra: SiteExtra | null = null

  private constructor(
    readonly info: ZoneInfo,
    private ctx: CityContext,
    private materials: MaterialShelf,
  ) {
    this.root.name = `zone-${info.zone}`
    this.root.visible = false
    this.mask = new NearCells(info.bounds)
    this.files = new Set(info.near.map(([x, y]) => `${x}_${y}`))
    this.cells = []
    this.still = ctx.params.has('freeze')
    this.pace = new Pace(this.still ? HURRY : BUDGET)
  }

  /** hurry: 아직 화면이 열리지 않아 멈칫해도 되면 몰아서 만든다 */
  static async load(ctx: CityContext, zone: string, shelf: (info: ZoneInfo) => Promise<MaterialShelf>, site: SiteModule, hurry: boolean) {
    const info = await patient(() => loadJson<ZoneInfo>(`zones/${zone}/zone.json`))
    // 켜기까지 쓸 것을 처음부터 모두 줄 세운다. 앞의 것을 푸는 동안 통신이 놀면 느린 곳에서 구역이 십여 초 늦게 켜진다
    const ahead = <T>(p: Promise<T>) => {
      // 기다리는 자리에 닿기 전에 실패해도 알리는 일은 그 자리가 한다
      p.catch(() => undefined)
      return p
    }
    const one = (k: string, shrink?: number) => ahead(patient(() => loadBin(`zones/${zone}/${k}.bin`, shrink)))
    const all = (kind: string, list: [number, number, number][]) =>
      ahead(Promise.all(list.map(([x, y]) => patient(() => loadBin(`zones/${zone}/${kind}_${x}_${y}.bin`)))))
    const swap = ctx.primeTileVariant(info.tiles, `zones/${zone}`)
    const parts = { far: all('far', info.far), ground: all('ground', info.ground), wires: all('wire', info.wires) }
    const picture = ahead(patient(() => loadPixels(`zones/${zone}/leaves.webp`)))
    const green = info.cover ? one('cover') : null
    const [mats, volume, windows, walk, props, shadow] = await Promise.all([
      shelf(info),
      one('light', device.zones.light),
      ...['windows', 'walk', 'props', 'shadow'].map((k) => one(k)),
    ] as const)
    const light = mats.paints.light
    light.use(volume)
    const v = new ZoneView(info, ctx, mats)
    const pace = hurry ? new Pace(HURRY) : v.pace
    const center: [number, number] = [(info.box[0] + info.box[2]) / 2, (info.box[1] + info.box[3]) / 2]
    const leaves = await picture
    const leafMap = light.own(dropPixels(leafTexture(leaves)))
    await pace.rest()
    v.props = new ZoneProps(props, center, leafMap, leaves.width, light, v.mask, !ctx.has('traffic'))
    v.walkMap = new WalkMap(walk, v.props.posts, info.outline)
    await v.props.spread(pace)
    v.root.add(v.props.group)
    v.cells = [...new Set([...v.files, ...v.props.cells.keys()])].map((k) => ({
      x: Number(k.split('_')[0]),
      y: Number(k.split('_')[1]),
      state: 'idle',
      props: [],
      level: 1,
    }))
    v.frames = new WindowFrames(windows, light)
    v.root.add(shadowShell(shadow))
    v.root.add(new WindowCards(windows, light, v.mask, mats.paints.pictures?.base ?? null).mesh)
    const [far, ground, wires] = await Promise.all([parts.far, parts.ground, parts.wires])
    for (const m of await mergeGroup(wires, 'wire', createWireMaterial(light), center, pace)) v.root.add(m)
    for (const kind of groupsIn([...far, ...ground])) for (const m of await mergeGroup([...far, ...ground], kind, mats.get(kind), center, pace)) v.root.add(m)
    if (green) {
      const cover = await green
      await pace.rest()
      v.cover = new GroundCover(cover, leafMap, leaves.width, light)
      v.root.add(v.cover.group)
    }
    v.extra = (await site.dress?.({ ctx, info, paints: mats.paints, walk: v.walkMap })) ?? null
    if (v.extra?.root) v.root.add(v.extra.root)
    await swap
    v.loaded = true
    return v
  }

  get busy() {
    return !this.loaded || this.switching > 0 || this.cells.some((c) => c.state === 'loading') || !!this.cover?.busy || !!this.extra?.busy?.()
  }

  /**
   * 켜는 프레임에 할 일이 남지 않게 그림과 정점, 그리기 기록을 여러 프레임에 나눠 올려 둔다. 화면에는 아무것도 나오지 않는다.
   * 다른 기능(차, 물의 반사)은 장면 바로 밑의 이름으로 구역이 켜졌는지 아므로, 그동안은 이름 없는 묶음에 넣어 둔다.
   */
  async prepare(textures: Iterable<Texture>, hurry: boolean) {
    const { scene, camera, renderer, quality } = this.ctx
    // 풀과 숲은 카메라를 보고 무엇을 그릴지 고른다
    this.cover?.update(camera, quality.distance, 0)
    this.extra?.update?.(camera, 0)
    await uploadTextures(renderer, textures, hurry)
    const stage = new Group()
    scene.add(stage)
    stage.add(this.root)
    this.root.visible = true
    try {
      const reveal = await this.warm(this.root, 'far', hurry)
      this.root.visible = false
      scene.add(this.root)
      reveal()
    } finally {
      stage.removeFromParent()
    }
  }

  /**
   * 보이지 않게 미리 그린다(shared/scene/warm-up.ts). 물의 반사는 카메라가 낮아진 뒤에야 구역의 벽과 유리를 담으므로,
   * 그때 셰이더를 조립하느라 화면이 서지 않게 재질마다 메시 하나는 반사 층까지 켠 채로 그린다.
   */
  private async warm(root: Object3D | Mesh[], kind: 'far' | 'near', hurry: boolean) {
    const lent: Mesh[] = []
    const lend = (o: Object3D) => {
      const m = o as Mesh
      if (!m.isMesh || m.layers.isEnabled(MIRROR)) return
      const { name, uuid } = m.material as Material
      if (UNREFLECTED.test(name) || this.reflected[kind].has(uuid)) return
      this.reflected[kind].add(uuid)
      m.layers.enable(MIRROR)
      lent.push(m)
    }
    if (Array.isArray(root)) root.forEach(lend)
    else root.traverse(lend)
    const reveal = await warmUp(root, hurry)
    return () => {
      for (const m of lent) m.layers.disable(MIRROR)
      reveal()
    }
  }

  show(on: boolean) {
    this.switching++
    // 구역과 도시 타일은 같은 프레임에 바뀌어야 겹치거나 비지 않는다
    const swap = this.ctx.setTileVariant(
      this.info.tiles,
      on ? `zones/${this.info.zone}` : null,
      () => {
        this.root.visible = this.live = on
        this.extra?.shown?.(on)
      },
      on && reach(this.info.bounds, this.ctx.camera.position) < EYEFUL,
    )
    void swap.finally(() => this.switching--)
  }

  private away(c: NearCell, eye: Vector3) {
    const dx = Math.max(c.x * NEAR - eye.x, 0, eye.x - (c.x + 1) * NEAR)
    const dz = Math.max(c.y * NEAR + eye.z, 0, -eye.z - (c.y + 1) * NEAR)
    return Math.hypot(dx, dz, Math.max(0, eye.y - 60))
  }

  /** 가까운 부품을 켜는 거리(m) */
  private reach(camera: PerspectiveCamera) {
    const zoom = TAN / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect)
    return this.range * Math.max(0.6, zoom) * this.ctx.quality.distance * device.zones.reach
  }

  update(camera: PerspectiveCamera, dt: number) {
    this.cover?.update(camera, this.ctx.quality.distance, dt)
    this.extra?.update?.(camera, dt)
    // 도시 타일과 아직 자리를 바꾸지 않았으면 가까운 칸은 기다린다
    if (!this.live) return
    const eye = camera.position
    const reach = this.reach(camera)
    for (const c of this.cells) {
      const d = this.away(c, eye)
      if (c.state === 'idle' && d < reach) this.fetch(c)
      else if (c.state === 'ready' && d > reach * 1.25 + 15) this.drop(c)
      else if (c.state === 'ready' && this.levelAt(d, reach, c.level) !== c.level) this.later(c, () => this.redress(c))
    }
    if (this.building || !this.queue.length) return
    // 한 번에 한 칸씩, 가까운 칸부터 만든다
    const next = this.queue.reduce((p, q) => (this.away(q.cell, eye) < this.away(p.cell, eye) ? q : p))
    this.queue.splice(this.queue.indexOf(next), 1)
    this.building = true
    void next
      .run()
      .catch((e: unknown) => {
        next.cell.state = 'failed'
        console.error('구역 칸을 만들지 못함', next.cell.x, next.cell.y, e)
      })
      .finally(() => (this.building = false))
  }

  /** 바로 곁의 차와 사람만 가장 자세한 단계로 둔다 */
  private levelAt(d: number, reach: number, now: 0 | 1): 0 | 1 {
    if (device.zones.reach < 1) return 1
    return d < reach * (now === 0 ? 0.5 : 0.38) ? 0 : 1
  }

  /** 만드는 동안에는 칸을 '받는 중'으로 두어 버리거나 다시 시키지 않는다 */
  private later(c: NearCell, run: () => Promise<void>) {
    c.state = 'loading'
    this.queue.push({ cell: c, run })
  }

  private fetch(c: NearCell) {
    c.state = 'loading'
    const file = this.files.has(`${c.x}_${c.y}`) ? patient(() => loadBin(`zones/${this.info.zone}/near_${c.x}_${c.y}.bin`)) : Promise.resolve(null)
    void file.then(
      (bin) => this.later(c, () => this.open(c, bin)),
      (e: unknown) => {
        c.state = 'failed'
        console.error('구역 칸을 불러오지 못함', c.x, c.y, e)
      },
    )
  }

  private async open(c: NearCell, bin: Container | null) {
    c.level = this.levelAt(this.away(c, this.ctx.camera.position), this.reach(this.ctx.camera), 1)
    const group = new Group()
    for (const m of bin ? buildBlock(bin, this.materials) : []) group.add(m)
    const props = await this.dress(c)
    if (this.gone) return
    for (const m of props) group.add(m)
    this.root.add(group)
    // 준비는 여러 칸이 겹쳐 해도 된다. 다음 칸을 만드는 일을 붙잡지 않는다
    void this.warm(group, 'near', this.still).then((reveal) => {
      if (this.gone) return void discard(group, this.cleaning)
      reveal()
      c.group = group
      c.props = props
      this.showFine(c)
      this.mask.set(c.x, c.y, true)
      c.state = 'ready'
    })
  }

  /** 거리 단계가 바뀐 칸의 부품과 창틀을 새로 만들어 한 프레임에 바꾼다. */
  private async redress(c: NearCell) {
    c.level = c.level === 0 ? 1 : 0
    const group = c.group!
    const props = await this.dress(c)
    if (this.gone) return
    for (const m of props) group.add(m)
    void this.warm(props, 'near', this.still).then((reveal) => {
      if (this.gone) return
      reveal()
      this.retire(c.props)
      c.props = props
      this.showFine(c)
      c.state = 'ready'
    })
  }

  /** 거리 단계마다 다시 만드는 것: 부품과 창틀. */
  private async dress(c: NearCell) {
    const props = await this.props.cell(c.x, c.y, c.level, this.pace)
    if (this.pace.spent) await this.pace.rest()
    const f = this.frames.build(c.x, c.y, c.level === 1)
    if (f) props.push(f)
    return props
  }

  private showFine(c: NearCell) {
    for (const m of c.group!.children) if (onlyBeside(m.name)) m.visible = c.level === 0
  }

  private drop(c: NearCell) {
    this.mask.set(c.x, c.y, false)
    if (c.group) this.retire([c.group])
    c.group = undefined
    c.props = []
    c.level = 1
    c.state = 'idle'
  }

  /** 장면에서는 바로 떼고 버리는 일은 다음 프레임들에 나눠 한다 */
  private retire(list: Object3D[]) {
    if (!list.length) return
    const bin = new Group()
    bin.add(...list)
    void discard(bin, this.cleaning)
  }

  /** 형상과 칸 그림을 버린다. 재질과 그림은 이것이 끝난 뒤에 만든 쪽(index.ts)이 버린다. */
  async dispose() {
    this.gone = true
    this.root.removeFromParent()
    await discard(this.root, this.cleaning)
    this.mask.dispose()
  }
}
