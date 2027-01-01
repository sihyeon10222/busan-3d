import {
  Color,
  DirectionalLight,
  Matrix3,
  PMREMGenerator,
  Vector2,
  Vector3,
  type CubeRenderTarget,
  type Scene,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import { loadBin, loadPixels } from '../../../shared/lib/loader'
import { uniform } from '../../../shared/tsl/tsl'
import { bakedSun, besideWall, world } from '../../../shared/tsl/world'
import { CloudDome } from './cloud-dome'
import { cloudPassed, cloudToneColors } from './cloud-look'
import { ExposureMeter } from './exposure-meter'
import { SKY_LEAST, highlightStops, meterStops, skyLimited } from './metering'
import { SkyLightNode, bounceLight, floorLight, skyLevel } from './sky-light-node'
import { SkyMaps, TIMES, createSkyNode, skyUniforms, type TimeKey } from './sky'
import { TIME_LOOKS, type TimeLook } from './time-looks'

/**
 * 화각이 정하는 것(views.json). 2차부터는 노출만 읽는다.
 * 화각마다 맞췄던 색·화이트밸런스·해무·대비는 원본의 17:30 렌더 한 장씩에 맞춘 값이라 시간대의 값(time-looks.ts)으로 대신했다.
 */
export interface PlaceLook {
  exposure: number
}

/** 하늘 화각들이 함께 쓰던 화이트밸런스(views.json의 w1~w7). 이제 모든 자리가 쓴다 */
const WHITE_BALANCE = [
  [0.98653, -0.0198, -0.00347],
  [0.00092, 1.00443, -0.00126],
  [0.0016, 0.00572, 1.0639],
]
/** 화각의 노출이 적힌 기준(하늘 화각의 값). 시간대의 노출은 이 높이의 값이고 화각의 값은 여기서 벗어난 만큼만 쓴다 */
export const AIR_EXPOSURE = 1.6

/** 밤에는 막 뜬 보름달이 해의 자리를 대신한다. 해가 진 반대편, 광안대교 너머의 낮은 하늘 */
const MOON = { dir: [0.82, 0.31, 0.47] as const, color: [0.00075, 0.00092, 0.0012] as const }

/** 옛 17:30 하늘의 평균 휘도(구운 하늘에서 잰 값). daylight의 기준 */
const GOLDEN_MEAN = 0.176

/** 원본 해무의 산란색 */
const HAZE_COLOR = new Color(0.66, 0.84, 1)

/** 해수면의 맑은 공기가 빛을 흩는 정도(1/m). 빨강, 초록, 파랑 */
const CLEAR_AIR = [5.8e-6, 1.35e-5, 3.31e-5] as const

/** 잰 밝기로 노출을 여닫는 범위(스톱) */
const METER_RANGE = [-0.6, 2.6] as const
/** 화면의 밝은 쪽이 하얗게 뜰 때 더 닫는 몫과 한도(스톱). 볕 든 모래밭과 흰 광장에서 걸린다 */
const HIGHLIGHT = { share: 1, limit: 0.9 } as const

/** 구름 그늘의 짙기와 구름이 흐르는 속도(m/s, 동·남) */
const CLOUD_SHADE = 0.62
const WIND = [5, -2.5] as const
/** 구름 밀도장 한 판의 변(m). world.ts의 CITY_SIZE와 같다 */
const CLOUD_TILE = 18000

/** 평균 반사율. 땅에서 되비치는 하늘빛에 쓴다 */
const ALBEDO = 0.16
/** 볕 받는 땅과 벽의 반사율(되비친 햇빛). 밝은 콘크리트와 벽돌, 칠한 벽의 어림 평균. 해의 색이 이미 따뜻해 거의 무채색으로 둔다 */
const SUNLIT_ALBEDO = new Color(0.39, 0.39, 0.38)

/** 시간대와 장소의 빛을 한곳에서 바꾼다. 갑자기 바뀌지 않게 1.5초에 걸쳐 섞는다. */
export class LookController {
  readonly sun = new DirectionalLight(0xffffff, 1)
  private sunColor = uniform(new Color(1, 1, 1))
  time: TimeKey = 'afternoon'
  private from: TimeKey = 'afternoon'
  private blend = 1
  private place: PlaceLook
  private shown: PlaceLook
  private pmrem: PMREMGenerator
  private target?: CubeRenderTarget
  private fillTarget?: CubeRenderTarget
  private envDirty = true
  private lastEnv = 0
  /** 환경맵을 마지막으로 구웠을 때의 밝기와 해무 색. 그 뒤로 달라진 만큼 매 프레임 곱해 굽는 사이의 계단을 없앤다 */
  private bakedLevel = 1
  private bakedHaze = new Color()
  private bakedFill = new Color()
  /** 시간대마다의 값. 화면에서 값을 찾을 때 실행 중에 바꿔 볼 수 있게 열어 둔다 */
  readonly looks: Record<TimeKey, TimeLook> = structuredClone(TIME_LOOKS)
  /**
   * 2차에 더한 효과의 스위치. 처음 값은 기기 단계가 정하고(shared/lib/device.ts의 light) 실행 중에 바꿔도 된다.
   * air = 맑은 공기의 푸른 산란, bounce = 되비친 햇빛, meter = 화면 밝기를 재는 노출(끄면 시간대의 노출 그대로),
   * clouds = 뭉게구름과 그 그림자,
   * fill = 가려진 하늘 대신 벽이 되비추는 빛(world.shadeFill. 셈 몇 번뿐이라 모든 단계에서 켠다. 끄면 단계마다 그늘의 밝기가 달라진다)
   */
  readonly effects = { ...device.light, fill: true }
  /** 마지막으로 환경맵을 구웠을 때의 스위치. 실행 중에 끄고 켜면 환경맵(구름, 땅에서 되비친 빛)을 다시 굽는다 */
  private bakedEffects = -1
  /** 장면의 밝기를 재는 측광기와, 그것으로 지금 더 열어 둔 노출(스톱) */
  meter?: ExposureMeter
  metered = 0
  private hurry = 0

  private constructor(
    private sky: SkyMaps,
    private scene: Scene,
    private renderer: WebGPURenderer,
    first: PlaceLook,
    /** 뭉게구름. 낮은 단계에서는 없다(null) */
    readonly dome: CloudDome | null,
  ) {
    this.place = this.shown = first
    // 달은 구운 자료에 없으므로 해가 없는 밤의 자리에 넣는다
    sky.times.night = { ...sky.times.night, dir: [...MOON.dir], sun: [...MOON.color] }
    this.pmrem = new PMREMGenerator(renderer)
    scene.add(this.sun, this.sun.target)
    // 구운 그늘은 실시간 그림자가 닿지 않는 먼 곳에도 걸려야 하므로 그림자 노드가 아니라 해의 색에 곱한다
    ;(this.sun as unknown as { colorNode: unknown }).colorNode = this.sunColor.mul(bakedSun(besideWall))
    scene.backgroundNode = createSkyNode(sky.cam, sky.cirrus, dome)
    const w = WHITE_BALANCE
    world.whiteBalance.value = new Matrix3(w[0][0], w[0][1], w[0][2], w[1][0], w[1][1], w[1][2], w[2][0], w[2][1], w[2][2])
    this.apply(1)
  }

  static async create(scene: Scene, renderer: WebGPURenderer, first: PlaceLook) {
    // 구름 밀도장은 환경맵에 구름을 넣을 때만 CPU에서 읽으므로 작게 받는다(셰이더가 읽는 2250² 판은 load-city가 올린다)
    const [bin, cirrus, field, puffs] = await Promise.all([
      loadBin('global/look.bin'),
      loadPixels('global/cirrus.webp'),
      loadPixels('global/cloud.webp', 256).catch(() => null),
      // 층을 펼친 그림이라 한도에 맞춰 줄이면 층의 경계가 어긋난다
      device.light.clouds ? loadPixels('global/puff.webp', { whole: true }) : null,
    ])
    const sky = new SkyMaps(bin, cirrus)
    if (field) sky.setClouds(field)
    const dome = puffs ? new CloudDome(renderer, puffs, Math.min(device.light.dome, device.limits.textureSize)) : null
    return { look: new LookController(sky, scene, renderer, first, dome), bin }
  }

  /** 그려진 장면(색 보정 전의 선형 그림)을 넘겨받아 밝기를 재기 시작한다. 재지 않으면 시간대의 노출 그대로다. */
  attachMeter(scene: Texture) {
    this.meter = new ExposureMeter(this.renderer, scene)
  }

  setTime(t: TimeKey, instant = false) {
    if (t === this.time || !TIMES.includes(t)) return
    this.from = this.time
    this.time = t
    this.blend = instant ? 1 : 0
    this.envDirty = true
    if (instant) this.hurry = 1
  }

  setPlace(p: PlaceLook, instant = false) {
    this.place = p
    if (instant) {
      this.shown = p
      this.hurry = 1
    }
  }

  /** 매 프레임. */
  update(dt: number, eye?: Vector3) {
    const k = 1 - Math.exp(-dt * 2.5)
    const gap = this.place.exposure - this.shown.exposure
    this.shown = Math.abs(gap) < 0.002 ? this.place : { exposure: this.shown.exposure + gap * k }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 1.5)
      this.envDirty = true
    }
    this.measure(dt)
    const drift = world.cloud.drift.value
    drift.set((drift.x - (WIND[0] * dt) / CLOUD_TILE + 1) % 1, (drift.y - (WIND[1] * dt) / CLOUD_TILE + 1) % 1)
    this.apply(this.blend)
    if (eye) {
      // 구름 위로 오르면 구름이 보이지 않는다. 그늘만 남기면 바다에 까닭 모를 검은 얼룩이 뜬다
      world.cloud.shade.value *= 1 - cloudPassed(eye.y)
      this.dome?.update(eye)
    }
  }

  /** 잰 밝기를 눈이 익듯 천천히 따라간다. 자리를 건너뛴 직후(hurry)에는 바로 맞춘다. */
  private measure(dt: number) {
    const m = this.meter
    if (!m || !this.effects.meter) {
      this.metered = 0
      return
    }
    m.update()
    if (m.value === null) return
    const s = this.blend * this.blend * (3 - 2 * this.blend)
    const pick = (f: (l: TimeLook) => number) => f(this.looks[this.from]) + (f(this.looks[this.time]) - f(this.looks[this.from])) * s
    const whole = meterStops(
      m.value,
      pick((l) => l.meterRef),
      pick((l) => l.meter),
      this.looks[this.time].meterRange ?? METER_RANGE,
    )
    // 밤과 해질녘의 밝은 쪽은 하늘이 아니라 불빛이라 묶지 않는다
    const day = this.looks[this.time].night < 0.5 && this.looks[this.from].night < 0.5
    const mean = day
      ? skyLimited(
          whole,
          m.sky,
          pick((l) => l.exposure),
          pick((l) => l.skyLeast ?? SKY_LEAST),
        )
      : whole
    // 그늘에 맞춰 연 자리(골목)에서는 볕 든 곳이 뜨는 것이 맞다. 열지 않은 자리에서만 밝은 쪽을 지킨다
    const guard = pick((l) => l.meter) > 0 ? highlightStops(m.bright, pick((l) => l.exposure) + Math.min(0, mean), HIGHLIGHT.share, HIGHLIGHT.limit) : 0
    const want = mean + guard * Math.min(1, Math.max(0, 1 - mean / 0.5))
    this.hurry = Math.max(0, this.hurry - dt)
    this.metered += (want - this.metered) * (1 - Math.exp(-dt * (this.hurry > 0 ? 12 : 1.8)))
  }

  private apply(t: number) {
    const s = t * t * (3 - 2 * t)
    const { from, time } = this
    const A = this.sky.times[from]
    const B = this.sky.times[time]
    const LA = this.looks[from]
    const LB = this.looks[time]
    const lerp = (a: number, b: number) => a + (b - a) * s
    const over = (pick: (l: TimeLook) => number) => lerp(pick(LA), pick(LB))
    const color = (pick: (l: TimeLook) => readonly number[]) => new Color().fromArray(pick(LA)).lerp(new Color().fromArray(pick(LB)), s)
    /*
     * 낮과 밤의 하늘은 밝기가 천 배 다르고 노출은 그 반대로 열린다. 빛을 그냥 섞으면 노출이 먼저 열려 화면이 하얗게 날아가므로,
     * 색은 몫(s)으로 섞고 밝기는 로그로 잇는다. 다 섞이면 무게가 정확히 0과 1이다.
     */
    const la = this.sky.level[from]
    const lb = this.sky.level[time]
    const weights: [number, number] = s >= 1 ? [0, 1] : [(1 - s) * (lb / la) ** s, s * (la / lb) ** (1 - s)]
    const level = la * weights[0] + lb * weights[1]
    const { dir, first, second } = this.light(s)
    world.sunDir.value.copy(dir)
    if (dir.y < 0.05) dir.setY(0.05).normalize()
    const sun = new Color(...A.sun).multiplyScalar(weights[0] * first * LA.sun).add(new Color(...B.sun).multiplyScalar(weights[1] * second * LB.sun))
    this.sunColor.value.copy(sun)
    this.sun.position.copy(dir.multiplyScalar(2000))
    skyUniforms.sunColor.value.copy(sun)
    bounceLight.value
      .copy(sun)
      .multiply(SUNLIT_ALBEDO)
      .multiplyScalar(this.effects.bounce ? over((l) => l.bounce) : 0)
    world.sunUp.value = over((l) => l.up)
    world.noon.value = over((l) => l.high)
    world.highSun.value = over((l) => l.highSun)
    world.ceiling.value.fromArray(color((l) => l.ceiling).toArray())
    world.night.value = over((l) => l.night)
    // 밤의 골목은 등불이 밝힌다. 달빛까지 되비추면 밤의 벽이 흐린 낮처럼 뜬다
    world.shadeFill.value = this.effects.fill ? 1 - world.night.value : 0
    world.skyglow.value = over((l) => l.skyglow)
    skyUniforms.a.value = TIMES.indexOf(from)
    skyUniforms.b.value = TIMES.indexOf(time)
    skyUniforms.wa.value = weights[0]
    skyUniforms.wb.value = weights[1]
    skyUniforms.cirrus.value = over((l) => l.cirrus)
    const shown: [Color, Color, Color, Color] = [color((l) => l.sky[0]), color((l) => l.sky[1]), color((l) => l.sky[2]), color((l) => l.sky[3])]
    skyUniforms.low.value.copy(shown[0])
    skyUniforms.mid.value.copy(shown[1])
    skyUniforms.high.value.copy(shown[2])
    skyUniforms.top.value.copy(shown[3])
    world.haze.value = 3.26e-5 * over((l) => l.haze)
    world.clearAir.value.fromArray(CLEAR_AIR).multiplyScalar(this.effects.air ? over((l) => l.air) : 0)
    const cover = this.effects.clouds ? over((l) => l.cloud) : 0
    world.cloud.cover.value = cover
    world.cloud.shade.value = cover > 0 ? CLOUD_SHADE * world.sunUp.value * (1 - world.night.value) : 0
    world.hazeSun.value
      .copy(sun)
      .multiply(HAZE_COLOR)
      .multiplyScalar(over((l) => l.glitter) / (4 * Math.PI))
    this.blendAir(weights, s, shown[0])
    world.exposure.value = 2 ** (over((l) => l.exposure) + (this.shown.exposure - AIR_EXPOSURE) * over((l) => l.place) + this.metered)
    const switches = (this.effects.bounce ? 1 : 0) | (this.effects.clouds ? 2 : 0)
    if (switches !== this.bakedEffects) this.envDirty = true
    this.bakedEffects = switches
    const now = performance.now()
    if (this.envDirty && (t >= 1 || now - this.lastEnv > 80)) {
      const fill = color((l) => l.fill)
      const zenith = new Vector3(0.3, 0.9, 0.3).normalize()
      const up = this.sky.sample(from, zenith).multiplyScalar(weights[0]).add(this.sky.sample(time, zenith).multiplyScalar(weights[1])).multiply(fill)
      // 땅에서 되비치는 빛: 평균 반사율 x (하늘빛 + 해가 드는 몫 25%). 반사에 비치는 땅의 밝기다
      const lit = sun.clone().multiplyScalar((Math.max(0, dir.y / 2000) * 0.25) / Math.PI)
      const skyFloor = up.multiplyScalar(1.6 * ALBEDO)
      const floor = skyFloor.clone().add(lit.multiplyScalar(ALBEDO))
      // 셰이더의 구름은 world.hazeSky(= 맑은 하늘의 평균 x 해무 색)로 색을 낸다. 환경맵의 구름도 같은 값에서 정한다
      const tone = (sky: Color) => cloudToneColors(sun, sky.clone().multiply(HAZE_COLOR))
      // 천정을 사진처럼 밝힌 몫은 눈에 보이는 하늘에만 준다. 반사에까지 주면 하늘을 보고 누운 길바닥이 남색 물을 먹는다
      const mirrored: [Color, Color, Color, Color] = [shown[0], shown[1], shown[2], shown[2]]
      this.sky.blendEnv(from, time, weights, mirrored, fill, floor, { height: world.cloud.height.value, cover, tone })
      // 확산에서는 되비친 햇빛을 자리마다의 지도로 따로 더한다. 그 효과를 끄면 예전처럼 고른 값을 쓴다
      floorLight.value.copy(this.effects.bounce ? skyFloor : floor)
      this.target = this.pmrem.fromEquirectangular(this.sky.env, this.target as never) as unknown as CubeRenderTarget
      this.fillTarget = this.pmrem.fromEquirectangular(this.sky.fill, this.fillTarget as never) as unknown as CubeRenderTarget
      if (!this.scene.environmentNode) this.scene.environmentNode = new SkyLightNode(this.target.texture, this.fillTarget.texture) as never
      this.bakedLevel = level
      this.bakedHaze.copy(this.sky.mean).multiply(HAZE_COLOR)
      this.bakedFill.copy(this.sky.fillMean)
      this.lastEnv = now
      if (t >= 1) this.envDirty = false
    }
    const since = level === this.bakedLevel ? 1 : level / this.bakedLevel
    skyLevel.value = since
    world.daylight.value = (this.sky.lightMean * since) / GOLDEN_MEAN
    world.hazeSky.value.copy(this.bakedHaze).multiplyScalar(since)
    world.fillSky.value.copy(this.bakedFill).multiplyScalar(since)
  }

  /**
   * 빛이 오는 방향과 두 시간대의 빛에 곱할 몫. 해와 달은 서로 반대편에 있으므로 하나가 다 사그라든 뒤에 다른 하나를 띄운다.
   * 그러지 않으면 그림자와 달이 하늘을 가로질러 쓸고 지나간다.
   */
  private light(s: number) {
    const a = new Vector3(...this.sky.times[this.from].dir).normalize()
    const b = new Vector3(...this.sky.times[this.time].dir).normalize()
    const up = (k: TimeKey) => this.looks[k].up
    if (!up(this.time) && up(this.from)) return { dir: a, first: 1, second: 1 }
    if (up(this.time) && !up(this.from)) return { dir: b, first: 1, second: 1 }
    if (a.dot(b) >= 0) return { dir: a.lerp(b, s).normalize(), first: 1, second: 1 }
    return { dir: s < 0.5 ? a : b, first: Math.max(0, 1 - 2 * s), second: Math.max(0, 2 * s - 1) }
  }

  /**
   * 수평선 쪽 공기의 색을 하늘의 아랫단에 맞춘다. low는 지평선의 하늘에 곱하는 색.
   * 해가 떠 있으면 그늘 속 공기는 하늘이 밝힌 만큼만 남긴다(해가 진 뒤와 밤에는 공기 전체가 하늘빛이다).
   */
  private blendAir(weights: [number, number], s: number, low: Color) {
    const air = world.air
    const parts = ['far', 'side', 'glow'] as const
    for (const p of parts) air[p].value.setRGB(0, 0, 0)
    const toward = new Vector2()
    ;[this.from, this.time].forEach((k, i) => {
      const h = this.sky.horizon[k]
      for (const p of parts) air[p].value.add(new Color(...h[p]).multiplyScalar(weights[i]))
      toward.addScaledVector(new Vector2(...h.toward), i ? s : 1 - s)
    })
    for (const p of parts) air[p].value.multiply(low)
    if (toward.lengthSq() > 1e-6) air.toward.value.copy(toward.normalize())
    const lum = (c: Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722
    const fromSky = lum(world.hazeSky.value)
    const fromSun = lum(world.hazeSun.value) * world.sunUp.value * (1 - world.night.value)
    air.shade.value = fromSky + fromSun > 0 ? fromSky / (fromSky + fromSun) : 1
  }
}
