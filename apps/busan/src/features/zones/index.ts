import { Texture, type Vector3 } from 'three/webgpu'
import type { Container } from '../../shared/lib/container'
import { device } from '../../shared/lib/device'
import type { CityContext, Feature } from '../../shared/lib/feature'
import { loadJson } from '../../shared/lib/loader'
import { compileBehind, uploadTextures } from '../../shared/scene/warm-up'
import { followLamps } from './lib/city-light-patch'
import { fetchWithin, mayEnter, mustLeave, reach, type Gate } from './lib/gate'
import { MaterialShelf } from './lib/materials'
import { patient } from './lib/patient'
import { loadSite, type SiteModule } from './lib/sites'
import { Surfaces, loadPictures } from './lib/surfaces'
import { ZoneLight } from './lib/zone-light'
import { ZoneView, type ZoneInfo } from './lib/zone-view'
import { loadSites, type ZoneSite } from './lib/zone-sites'

/** 켜는 거리(m). 높이는 RISE배로 친다 */
const ENTER = 420
/**
 * 구역의 자료는 거리에서 본 원본 화각에 맞춰 만들어 건물의 옆과 뒤, 지붕이 비어 있다. 위에서는 도시 타일이 더 낫다.
 * 그래서 높이 차를 이 배로 쳐서, 곧장 내려올 때는 180m쯤에서 켠다.
 * 건물이 빽빽한 서면과 남포는 여기에 더해 땅에서 40m 위로는 켜지 않는다(구역의 CFG `ceiling`, lib/gate.ts)
 */
const RISE = 3
/** 켜기까지 몇 초가 걸리므로 이만큼 가까워지면 받기 시작한다 */
const FETCH = 900
/**
 * 투어 중에 켜는 거리. 투어 경로는 구역에 176m까지 다가가므로 비행 중에는 켜지지 않는다.
 * ctx.touring()은 투어를 멈춰 두고 직접 날 때도 참이라, 그 사람이 구역으로 내려오면 켠다
 */
const TOURING = 150
/** 켠 거리의 이만큼 밖으로 나가야 끈다 */
const LEAVE = 1.3
/** 앱을 연 뒤 이 시간(ms) 안에 받기 시작한 구역은 첫 화면이 열리기 전이라 멈칫해도 된다 */
const OPENING = 4000

const createShelf = async (light: ZoneLight, info: ZoneInfo, site: SiteModule) => {
  light.look = info.look ?? {}
  const [surfaces, pictures] = await Promise.all([Surfaces.shared(), info.pictures ? loadPictures(info.zone, info.pictures) : null])
  if (pictures) {
    light.own(pictures.base)
    light.own(pictures.mask)
  }
  return new MaterialShelf({ surfaces, light, pictures, sign: info.sign ?? null }, site.materials)
}

/** 구역이 맡긴 그림을 적어 두는 빛. 켜기 전에 나눠 올리는 데 쓴다. */
class StockedLight extends ZoneLight {
  readonly textures = new Set<Texture>()

  override own<T extends { dispose(): void }>(x: T): T {
    if (x instanceof Texture) this.textures.add(x)
    return super.own(x)
  }

  override use(c: Container) {
    super.use(c)
    // 하늘빛 부피는 own을 거치지 않는다
    this.textures.add((this as unknown as { map: { value: Texture } }).map.value)
  }
}

/** 구역 하나를 받고 켜고 끄고 버리는 일. */
class Site {
  view: ZoneView | null = null
  loading = false
  shown = false
  private failed = false
  private light: StockedLight
  private born = performance.now()

  constructor(
    private ctx: CityContext,
    readonly at: ZoneSite,
    /** 구역 영역 [서, 남, 동, 북] */
    private bounds: ZoneInfo['bounds'],
  ) {
    this.light = new StockedLight(ctx.scene)
  }

  private get enter() {
    return this.at.enter ?? ENTER
  }

  private get limits(): Gate {
    return { enter: this.enter, leave: LEAVE, ceiling: this.at.ceiling }
  }

  /** 구역 영역까지의 거리(m). rise: 높이 차에 곱하는 수 */
  private from(p: Vector3, rise = 1) {
    return reach(this.bounds, p, rise)
  }

  /** 발밑의 땅에서 잰 높이(m). 용두산처럼 땅이 높은 곳을 걸을 때도 낮게 나온다 */
  private above({ x, y, z }: Vector3) {
    return y - this.ctx.groundAt(x, z)
  }

  /** 켜고 끄는 데 쓰는 거리 */
  private get distance() {
    return this.from(this.ctx.camera.position, RISE)
  }

  /** 지금 이 거리 안에 들면 켠다. 끄는 거리는 투어 중에도 평소와 같다 */
  private get gate() {
    return this.ctx.touring() ? Math.min(this.enter, TOURING) : this.enter
  }

  /** 지금 자리에서 켜도 되는지 */
  private get welcome() {
    return mayEnter(this.limits, this.distance, this.above(this.ctx.camera.position), this.gate)
  }

  /** 도착할 자리에서 켜질 구역인지 */
  private get ahead() {
    const goal = this.ctx.heading()
    return mayEnter(this.limits, this.from(goal, RISE), this.above(goal))
  }

  /**
   * 장소로 옮겨 가는 중이고 도착할 자리가 이 구역인지. 서면과 남포는 땅에서 40m 안에서만 켜져, 그 높이까지 내려온 뒤에 켜면
   * 도시 타일을 구역 판으로 바꾸는 2초 동안 도착한 화면에 옛 건물이 서 있다. 이때는 아직 하늘에 있어도 켠다
   */
  private get arriving() {
    return !this.ctx.touring() && this.ctx.heading() !== this.ctx.camera.position && this.ahead
  }

  get busy() {
    return this.loading || (!!this.view && (this.shown ? this.view.busy : this.welcome))
  }

  /** 도착할 자리에서 켜질 구역인데 아직 받는 중이거나 도시 타일과 자리를 바꾸는 중 */
  get awaited() {
    // 투어는 곁을 지나기만 해도 ahead가 참이지만 구역을 켜지 않는다. 기다리면 끝나지 않는다
    if (this.ctx.touring()) return this.loading && this.ahead
    return !this.failed && this.ahead && !this.view?.live
  }

  update(dt: number) {
    const d = this.distance
    const far = this.from(this.ctx.camera.position)
    // 장소로 옮겨 갈 때는 떠나는 순간부터 도착할 구역을 받는다. 다가간 뒤에 받으면 도착한 화면이 눈앞에서 바뀐다
    const goal = this.from(this.ctx.heading(), RISE)
    const height = this.above(this.ctx.camera.position)
    const near = this.ctx.touring() ? this.welcome : far < fetchWithin(FETCH, device.zones.forget) || this.ahead
    if (near && !this.view && !this.loading && !this.failed) void this.load()
    const v = this.view
    if (!v) return
    // 떠나는 중에 다 받아졌으면 잠깐 켰다 끄지 않는다.
    // 메모리를 돌려주는 거리(마지막 가지)는 기기 단계가 정한다. 휴대폰은 한 번에 한 구역만 쥔다
    const arriving = this.arriving
    if (!this.shown && (this.welcome || arriving) && goal < this.enter * LEAVE) {
      this.shown = true
      v.show(true)
    } else if (this.shown && !arriving && mustLeave(this.limits, d, height)) {
      this.shown = false
      v.show(false)
    } else if (!this.shown && far > device.zones.forget && !v.live && !this.ahead) this.forget()
    if (this.shown) v.update(this.ctx.camera, dt)
  }

  private async load() {
    this.loading = true
    try {
      const site = await loadSite(this.at.name)
      const { light } = this
      const { renderer, params } = this.ctx
      const hurry = params.has('freeze') || performance.now() - this.born < OPENING
      let early: Promise<void> | undefined
      const shelf = async (info: ZoneInfo) => {
        const s = await createShelf(light, info, site)
        // 가장 큰 그림(간판, 모든 구역이 함께 쓰는 재질 그림)은 형상을 만드는 동안 올려 기다리는 시간을 줄인다
        const shared = Object.values(s.paints.surfaces).filter((v): v is Texture => v instanceof Texture)
        early = uploadTextures(renderer, [...shared, ...light.textures], hurry)
        return s
      }
      const v = await ZoneView.load(this.ctx, this.at.name, shelf, site, hurry)
      await early
      await v.prepare(light.textures, hurry)
      this.view = v
    } catch (e) {
      this.failed = true
      console.error('구역을 불러오지 못함', this.at.name, e)
    } finally {
      this.loading = false
    }
  }

  private forget() {
    const { view, light } = this
    // 재질을 먼저 버리면 그 재질의 그리기 기록이 한 프레임에 모두 지워진다
    void view?.dispose().then(() => light.dispose())
    this.view = null
    this.light = new StockedLight(this.ctx.scene)
  }
}

/** 구역 영역 [서, 남, 동, 북]. 받지 못하면 둥근 자리를 둘러싼 상자로 어림한다. */
const boundsOf = async ({ name, center: [x, y], radius: r }: ZoneSite): Promise<ZoneInfo['bounds']> => {
  try {
    return (await patient(() => loadJson<Pick<ZoneInfo, 'bounds'>>(`zones/${name}/zone.json`))).bounds
  } catch {
    return [x - r, y - r, x + r, y + r]
  }
}

/** 눈높이로 걸어 다니는 구역들. 600m 안에 들면 불러오고, 그 자리의 도시 타일을 구역을 뺀 판으로 바꾼다. */
export const create = async (ctx: CityContext): Promise<Feature> => {
  // 멈춘 화면을 찍을 때는 그림자와 반사가 빠진 채 찍히지 않게 바로 만든다
  compileBehind(ctx.renderer, ctx.params.has('freeze') ? undefined : ctx)
  const list = await loadSites(ctx.params.get('zones'))
  const sites = await Promise.all(list.map(async (z) => new Site(ctx, z, await boundsOf(z))))
  const active = () => sites.filter((s) => s.shown && s.view?.live && s.view.walkMap)
  return {
    name: 'zones',
    walk: (from, to) => active().reduce((p, s) => s.view!.walkMap.walk(from, p), to),
    groundAt: (x, z) => {
      for (const s of active()) {
        const y = s.view!.walkMap.height(x, z)
        if (y !== null) return y
      }
      return null
    },
    busy: () => sites.some((s) => s.busy),
    awaited: () => sites.some((s) => s.awaited),
    update: (dt) => {
      followLamps(ctx.renderer)
      for (const s of sites) s.update(dt)
    },
  }
}
