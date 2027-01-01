import {
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  NodeMaterial,
  PMREMGenerator,
  QuadMesh,
  RenderTarget,
  RendererUtils,
  RepeatWrapping,
  Vector3,
  type CubeRenderTarget,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import { loadBin, loadPixels } from '../../../shared/lib/loader'
import { pmremTexture, uniform, type N } from '../../../shared/tsl/tsl'
import { bakedSun, besideWall, world } from '../../../shared/tsl/world'
import { createDeck } from './cloud-deck'
import { CloudDome, type CloudQuality } from './cloud-dome'
import { CLOUDS } from './cloud-looks'
import { SkyLightNode, skyLevel } from './sky-light-node'
import { SkyMaps, TIMES, createAir, createCloudyEnv, createSkyNode, skyUniforms, type TimeKey } from './sky'
import { develop } from './film'

export interface Grade {
  sky?: number[][] | null
  diffuse?: number[] | null
  sun?: number[] | null
}

/** 화각이 정하는 노출·색·해무(views.json) */
export interface PlaceLook {
  exposure: number
  wb: number[][]
  haze: number
  look: 'mhc' | 'hc'
  grade?: Grade
  cirrus?: number | null
  /** 구름 무늬 세 벌(하늘 화각, 구역, 북항 D6)을 섞는 몫 */
  clouds?: number[]
}

/** 시간대마다 노출을 얼마나 더 여는지(스톱). 17:30이 기준이고 나머지는 연출이다. */
const EXPOSURE: Record<TimeKey, number> = { noon: -1.15, golden: 0, dusk: 4.6, night: 6.6 }
const NIGHT: Record<TimeKey, number> = { noon: 0, golden: 0, dusk: 0.75, night: 1 }
/**
 * 가로등과 밤하늘 바닥빛의 세기. 해질녘의 기준 노출은 밤보다 2스톱 닫혀 있어, 밤의 세기 그대로면 켜진 등 아래의 길이 밝아지지 않고 숲이 밤보다 검다.
 * 실제로는 하늘빛에 묻히지만, 불이 들어오는 때로 읽히게 더 준다(연출)
 */
const LAMPS: Record<TimeKey, number> = { noon: 0, golden: 0, dusk: 1.5, night: 1 }
/**
 * 바다 높이의 공기가 빛을 흩는 정도(1/m). 6e-5면 1km 밖의 언덕이 6%, 5km 밖의 시가지가 26% 물러난다.
 * 늦가을 부산의 맑은 날 사진에서는 300m 안에 공기의 흔적이 거의 없다(campus/refs/roadview.md)
 */
const HAZE: Record<TimeKey, number> = { noon: 5.5e-5, golden: 7e-5, dusk: 7e-5, night: 7e-5 }

/**
 * 화각마다 맞춘 색과 노출은 원본의 17:30 렌더에서 잰 것이라 다른 시간의 빛에는 맞지 않는다(해질녘 거리가 자줏빛이 되고 한낮의 모래가 하얗게 날아간다).
 * 여기 적은 만큼만 남기고 나머지는 하늘 화각의 중립값으로 돌린다.
 */
const KEEP: Record<TimeKey, { grade: number; exposure: number }> = {
  noon: { grade: 0.15, exposure: 0.6 },
  golden: { grade: 1, exposure: 1 },
  dusk: { grade: 0.1, exposure: 0.55 },
  night: { grade: 0.1, exposure: 0.35 },
}
/** 하늘 화각들이 함께 쓰는 화이트밸런스(views.json)와 노출 */
const AIR_WB = [
  [0.98653, -0.0198, -0.00347],
  [0.00092, 1.00443, -0.00126],
  [0.0016, 0.00572, 1.0639],
]
const AIR_EXPOSURE = 1.6

/** 밤에는 막 뜬 보름달이 해의 자리를 대신한다. 해가 진 반대편, 광안대교 너머의 낮은 하늘 */
const MOON = { dir: [0.82, 0.31, 0.47] as const, color: [0.00075, 0.00092, 0.0012] as const }
/** 바다의 반짝임에 드는 달빛의 몫. 다 주면 먼바다의 달기둥이 네모난 흰 판으로 보인다 */
const GLITTER: Record<TimeKey, number> = { noon: 1, golden: 1, dusk: 1, night: 0.14 }
/** 해나 달이 떠 있는지 */
const UP: Record<TimeKey, number> = { noon: 1, golden: 1, dusk: 0, night: 1 }
/** 구운 그늘 가운데 한낮의 것을 쓰는지 */
const HIGH: Record<TimeKey, number> = { noon: 1, golden: 0, dusk: 0, night: 1 }
/** 공기에 번지는 도시 불빛(연출) */
const SKYGLOW: Record<TimeKey, number> = { noon: 0, golden: 0, dusk: 0.0005, night: 0.0008 }

/** 흘러간 구름을 반사에 다시 담는 사이(초) */
const ENV_REST = 2.5

/** 17:30 하늘의 평균 휘도(구운 하늘에서 잰 값). daylight의 기준 */
const GOLDEN_MEAN = 0.176

/** 보이는 하늘에 곱하는 색(지평선, 6도, 25도 위). 구운 하늘은 늦은 오후의 지평선이 올리브빛으로 기울어 복숭앗빛으로 되돌린다 */
const SKY_TINT: Record<TimeKey, [number, number, number][]> = {
  noon: [
    [1.04, 1, 0.97],
    [1.02, 1, 0.98],
    [0.98, 0.97, 0.97],
  ],
  golden: [
    [1.16, 0.97, 0.95],
    [1.07, 0.95, 0.98],
    [0.98, 0.94, 1.02],
  ],
  dusk: [
    [1, 1, 1],
    [1, 1, 1],
    [1, 1, 1],
  ],
  night: [
    [1, 1, 1],
    [1, 1, 1],
    [1, 1, 1],
  ],
}

/** 원본 해무의 산란색 */
const HAZE_COLOR = new Color(0.66, 0.84, 1)

/** 시간대와 장소의 빛을 한곳에서 바꾼다. 갑자기 바뀌지 않게 1.5초에 걸쳐 섞는다. */
export class LookController {
  readonly sun = new DirectionalLight(0xffffff, 1)
  private sunColor = uniform(new Color(1, 1, 1))
  time: TimeKey = 'golden'
  private from: TimeKey = 'golden'
  private blend = 1
  private place: PlaceLook
  private shown: PlaceLook
  private pmrem: PMREMGenerator
  private target?: CubeRenderTarget
  private envDirty = true
  private lastEnv = 0
  /** 환경맵을 마지막으로 구웠을 때의 밝기와 해무 색. 그 뒤로 달라진 만큼 매 프레임 곱해 굽는 사이의 계단을 없앤다 */
  private bakedLevel = 1
  private bakedHaze = new Color()
  private dome: CloudDome | null = null
  /** 구름을 얹은 환경. 유리와 물이 비춘다 */
  private cloudy: { target: RenderTarget; quad: QuadMesh } | null = null
  /** 환경맵에 담긴 구름이 언제 것인지(초). 흘러간 만큼 가끔 다시 굽는다 */
  private envAge = 0

  private constructor(
    private sky: SkyMaps,
    private scene: Scene,
    private renderer: WebGPURenderer,
    first: PlaceLook,
  ) {
    this.place = this.shown = first
    // 달은 구운 자료에 없으므로 해가 없는 밤의 자리에 넣는다
    sky.times.night = { ...sky.times.night, dir: [...MOON.dir], sun: [...MOON.color] }
    this.pmrem = new PMREMGenerator(renderer)
    scene.add(this.sun, this.sun.target)
    // 구운 그늘은 실시간 그림자가 닿지 않는 먼 곳에도 걸려야 하므로 그림자 노드가 아니라 해의 색에 곱한다
    ;(this.sun as unknown as { colorNode: unknown }).colorNode = this.sunColor.mul(bakedSun(besideWall))
    scene.backgroundNode = createSkyNode(sky.cam, sky.clouds, null)
    this.apply(1)
  }

  static async create(scene: Scene, renderer: WebGPURenderer, first: PlaceLook) {
    const [bin, clouds] = await Promise.all([loadBin('global/look.bin'), loadPixels('global/clouds.webp')])
    return { look: new LookController(new SkyMaps(bin, clouds), scene, renderer, first), bin }
  }

  /** 구름을 띄운다. 땅의 그늘과 같은 잡음 그림을 읽으므로 그 그림을 받은 뒤에 부른다 */
  startClouds(q: CloudQuality, eye: Vector3) {
    const lit = Object.fromEntries(
      TIMES.map((k) => {
        const c = CLOUDS[k]
        const t = this.sky.times[k]
        return [
          k,
          {
            dir: new Vector3(...(c.sun?.dir ?? t.dir)).normalize(),
            sun: new Color(...(c.sun?.color ?? t.sun)),
            fill: this.sky.up[k].clone().multiply(new Color(...c.fill)),
          },
        ]
      }),
    ) as Record<TimeKey, { dir: Vector3; sun: Color; fill: Color }>
    const dome = (this.dome = new CloudDome(this.renderer, q, lit))
    dome.paintNow(this.time, eye)
    const target = new RenderTarget(1024, 512, { type: HalfFloatType, depthBuffer: false, generateMipmaps: false })
    target.texture.mapping = EquirectangularReflectionMapping
    target.texture.minFilter = target.texture.magFilter = LinearFilter
    target.texture.wrapS = RepeatWrapping
    const m = new NodeMaterial()
    m.name = 'cloudy-env'
    m.fragmentNode = createCloudyEnv(this.sky.env, dome)
    this.cloudy = { target, quad: new QuadMesh(m) }
    this.scene.backgroundNode = createSkyNode(this.sky.cam, this.sky.clouds, dome)
    this.envDirty = true
    this.apply(1)
  }

  /** 구름의 시계(초). 화면을 견줄 때 손으로 정하고 바로 다시 그린다 */
  setCloudTime(t: number) {
    if (!this.dome) return
    this.dome.time = t
    this.dome.paintNow(this.time, this.dome.eye.value)
    this.envDirty = true
  }

  /** 먼 곳이 잠기는 공기의 색(방향 -> 휘도) */
  air(): N {
    return createAir(this.sky.cam)
  }

  /** 구름보다 높이 올라갔을 때 화면에 바로 그리는 구름. steps = 시선 하나의 걸음 수 */
  deck(steps: number, steady: boolean) {
    return this.dome ? createDeck(this.dome, steps, steady) : null
  }

  /** 노출을 더 열거나 닫는 양(스톱). 화면의 밝기를 재서 맞추는 쪽이 정한다 */
  exposureBias = 0

  /** 하늘 환경맵을 한 방향으로 읽은 휘도. 유리처럼 반사를 손으로 짜는 재질이 쓴다 */
  skyRadiance(dir: N, rough: N): N {
    return pmremTexture(this.target!.texture, dir, rough).mul(skyLevel)
  }

  /** 하늘 가림을 재질이 정하는 하늘빛(실내용). 재질의 envNode에 넣는다. open = (지평선 쪽, 그 위)의 열린 정도 */
  skyLight(open: unknown, indoor = false, around = false) {
    return new SkyLightNode(this.target!.texture, open, indoor, around)
  }

  setTime(t: TimeKey, instant = false) {
    if (t === this.time) return
    this.from = this.time
    this.time = t
    this.blend = instant ? 1 : 0
    if (instant) this.dome?.paintNow(t, this.dome.eye.value)
    this.envDirty = true
  }

  setPlace(p: PlaceLook, instant = false) {
    this.place = p
    if (instant) this.shown = p
    this.envDirty = true
  }

  /** 매 프레임. eye = 보는 자리, still이면 구름이 흐르지 않는다(화면 찍기용) */
  update(dt: number, eye: Vector3, still = false) {
    const k = 1 - Math.exp(-dt * 2.5)
    this.shown = mixPlace(this.shown, this.place, k)
    // 새 시간대의 구름이 다 그려진 뒤에 빛을 바꾸기 시작한다. 한낮의 빛을 받은 구름이 밤하늘에 남지 않게 한다
    const ready = this.dome ? this.dome.update(still ? 0 : dt, eye, this.time, dt) : true
    if (this.dome && !still) {
      this.envAge += dt
    }
    if (this.blend < 1 && ready) {
      this.blend = Math.min(1, this.blend + dt / 1.5)
      this.envDirty = true
    }
    this.apply(this.blend)
  }

  private apply(t: number) {
    const s = t * t * (3 - 2 * t)
    const { from, time } = this
    const A = this.sky.times[from]
    const B = this.sky.times[time]
    const lerp = (a: number, b: number) => a + (b - a) * s
    const over = (table: Record<TimeKey, number>) => lerp(table[from], table[time])
    /*
     * 17:30과 밤의 하늘은 밝기가 천 배 다르고 노출은 그 반대로 열린다. 빛을 그냥 섞으면 노출이 먼저 열려 화면이 하얗게 날아가므로,
     * 색은 몫(s)으로 섞고 밝기는 로그로 잇는다. 다 섞이면 무게가 정확히 0과 1이다.
     */
    const la = this.sky.level[from]
    const lb = this.sky.level[time]
    const weights: [number, number] = s >= 1 ? [0, 1] : [(1 - s) * (lb / la) ** s, s * (la / lb) ** (1 - s)]
    const level = la * weights[0] + lb * weights[1]
    const place = neutral(this.shown, lerp(KEEP[from].grade, KEEP[time].grade), lerp(KEEP[from].exposure, KEEP[time].exposure))
    const g = place.grade
    const sunGrade = new Color(...((g?.sun ?? [1, 1, 1]) as [number, number, number]))
    const { dir, first, second } = this.light(s)
    world.sunDir.value.copy(dir)
    if (dir.y < 0.05) dir.setY(0.05).normalize()
    const sun = new Color(...A.sun)
      .multiplyScalar(weights[0] * first)
      .add(new Color(...B.sun).multiplyScalar(weights[1] * second))
      .multiply(sunGrade)
    this.sunColor.value.copy(sun)
    world.sunLight.value.copy(sun)
    this.sun.position.copy(dir.multiplyScalar(2000))
    skyUniforms.sunColor.value.copy(sun)
    world.sunUp.value = over(UP)
    world.noon.value = lerp(from === 'noon' ? 1 : 0, time === 'noon' ? 1 : 0)
    world.highSun.value = over(HIGH)
    world.night.value = over(NIGHT)
    world.lamps.value = over(LAMPS)
    world.skyglow.value = over(SKYGLOW)
    if (this.dome) {
      // 구름 그림 두 장이 저마다의 시간대 하늘을 배경으로 얹힌다. 시간대가 바뀌지 않는 동안에는 같은 시간대의 묵은 그림과 새 그림 사이를 섞는다
      if (s < 1 && this.dome.showing === time) this.dome.share(weights[0], weights[1])
      const [p, q] = this.dome.times
      skyUniforms.a.value = TIMES.indexOf(p)
      skyUniforms.b.value = TIMES.indexOf(q)
      skyUniforms.wa.value = this.dome.weights.value.x
      skyUniforms.wb.value = this.dome.weights.value.y
    } else {
      skyUniforms.a.value = TIMES.indexOf(from)
      skyUniforms.b.value = TIMES.indexOf(time)
      skyUniforms.wa.value = weights[0]
      skyUniforms.wb.value = weights[1]
    }
    skyUniforms.clouds.value.fromArray(place.clouds ?? [1, 0, 0]).multiplyScalar(place.cirrus ?? 0.35)
    const c = (i: number) => {
      const t = (j: number) => lerp(SKY_TINT[from][i][j], SKY_TINT[time][i][j])
      return new Color(...((g?.sky?.[i] ?? [1, 1, 1]) as [number, number, number])).multiply(new Color(t(0), t(1), t(2)))
    }
    skyUniforms.low.value.copy(c(0))
    skyUniforms.mid.value.copy(c(1))
    skyUniforms.high.value.copy(c(2))
    world.skyLow.value.copy(c(0))
    world.skyMid.value.copy(c(1))
    world.skyHigh.value.copy(c(2))
    world.haze.value = place.haze * over(HAZE)
    world.hazeSun.value
      .copy(sun)
      .multiply(HAZE_COLOR)
      .multiplyScalar(over(GLITTER) / (4 * Math.PI))
    develop(from, time, s)
    world.exposure.value = 2 ** (place.exposure + over(EXPOSURE) + this.exposureBias)
    world.contrast.value = place.look === 'hc' ? 1 : 0
    const w = place.wb
    world.whiteBalance.value = new Matrix3(w[0][0], w[0][1], w[0][2], w[1][0], w[1][1], w[1][2], w[2][0], w[2][1], w[2][2])
    const now = performance.now()
    if (this.envDirty && (t >= 1 || now - this.lastEnv > 80)) {
      const tint = new Color(...((g?.diffuse ?? [1, 1, 1]) as [number, number, number]))
      const zenith = new Vector3(0.3, 0.9, 0.3).normalize()
      const up = this.sky.sample(from, zenith).multiplyScalar(weights[0]).add(this.sky.sample(time, zenith).multiplyScalar(weights[1]))
      // 땅에서 되비치는 빛: 평균 반사율 0.16 x (하늘빛 + 해가 드는 몫 25%)
      const lit = sun.clone().multiplyScalar((Math.max(0, dir.y / 2000) * 0.25) / Math.PI)
      const floor = up.multiplyScalar(1.6).add(lit).multiplyScalar(0.16)
      const puff = (k: TimeKey, w: number) => {
        const c = CLOUDS[k]
        const sun = new Color(...(c.sun?.color ?? this.sky.times[k].sun)).multiplyScalar(0.11 * c.low)
        return sun
          .add(
            this.sky.up[k]
              .clone()
              .multiply(new Color(...c.fill))
              .multiplyScalar(0.75),
          )
          .multiplyScalar(w)
      }
      const cover = this.dome ? lerp(CLOUDS[from].cover + CLOUDS[from].high * 0.5, CLOUDS[time].cover + CLOUDS[time].high * 0.5) : 0
      this.sky.blendEnv(from, time, weights, tint, floor, { cover, color: puff(from, weights[0]).add(puff(time, weights[1])) })
      world.skyTint.value.copy(tint)
      this.target = this.pmrem.fromEquirectangular(this.withClouds(), this.target as never) as unknown as CubeRenderTarget
      this.envAge = 0
      if (!this.scene.environmentNode) this.scene.environmentNode = new SkyLightNode(this.target.texture) as never
      this.bakedLevel = level
      this.bakedHaze.copy(this.sky.mean).multiply(HAZE_COLOR)
      this.lastEnv = now
      if (t >= 1) this.envDirty = false
    } else if (this.envAge > ENV_REST) {
      // 구름만 흘러갔다. 맑은 하늘은 그대로이므로 CPU에서 다시 섞지 않고(10ms가 든다) 구름만 새로 얹는다
      this.target = this.pmrem.fromEquirectangular(this.withClouds(), this.target as never) as unknown as CubeRenderTarget
      this.envAge = 0
    }
    const since = level === this.bakedLevel ? 1 : level / this.bakedLevel
    skyLevel.value = since
    const m = this.sky.mean
    world.daylight.value = (((m.r + m.g + m.b) / 3) * since) / GOLDEN_MEAN
    world.hazeSky.value.copy(this.bakedHaze).multiplyScalar(since)
  }

  /** 환경맵으로 구울 하늘. 구름이 있으면 얹는다 */
  private withClouds() {
    if (!this.cloudy) return this.sky.env
    const { target, quad } = this.cloudy
    const r = this.renderer
    const state = RendererUtils.resetRendererState(r, {} as never)
    r.setRenderTarget(target)
    quad.render(r)
    RendererUtils.restoreRendererState(r, state)
    return target.texture
  }

  /**
   * 빛이 오는 방향과 두 시간대의 빛에 곱할 몫. 해와 달은 서로 반대편에 있으므로 하나가 다 사그라든 뒤에 다른 하나를 띄운다.
   * 그러지 않으면 그림자와 달이 하늘을 가로질러 쓸고 지나간다.
   */
  private light(s: number) {
    const a = new Vector3(...this.sky.times[this.from].dir).normalize()
    const b = new Vector3(...this.sky.times[this.time].dir).normalize()
    if (!UP[this.time] && UP[this.from]) return { dir: a, first: 1, second: 1 }
    if (UP[this.time] && !UP[this.from]) return { dir: b, first: 1, second: 1 }
    if (a.dot(b) >= 0) return { dir: a.lerp(b, s).normalize(), first: 1, second: 1 }
    return { dir: s < 0.5 ? a : b, first: Math.max(0, 1 - 2 * s), second: Math.max(0, 2 * s - 1) }
  }
}

/** 화각의 색을 grade만큼, 노출의 치우침을 exposure만큼만 남긴다. 둘 다 1이면(17:30) 받은 그대로 돌려준다. */
const neutral = (p: PlaceLook, grade: number, exposure: number): PlaceLook => {
  if (grade === 1 && exposure === 1) return p
  const m = (x: number | undefined, y: number) => y + ((x ?? y) - y) * grade
  const three = (x: number[] | null | undefined) => [0, 1, 2].map((i) => m(x?.[i], 1))
  return {
    ...p,
    exposure: AIR_EXPOSURE + (p.exposure - AIR_EXPOSURE) * exposure,
    wb: p.wb.map((r, i) => r.map((v, j) => m(v, AIR_WB[i][j]))),
    grade: { sun: three(p.grade?.sun), diffuse: three(p.grade?.diffuse), sky: [0, 1, 2].map((i) => three(p.grade?.sky?.[i])) },
  }
}

const mixPlace = (a: PlaceLook, b: PlaceLook, k: number): PlaceLook => {
  if (a === b) return b
  const m = (x: number, y: number) => x + (y - x) * k
  const arr = (x: number[] | null | undefined, y: number[] | null | undefined) => [0, 1, 2].map((i) => m(x?.[i] ?? 1, y?.[i] ?? 1))
  const done = Math.abs(a.exposure - b.exposure) < 0.002 && Math.abs(a.haze - b.haze) < 0.002
  if (done) return b
  return {
    exposure: m(a.exposure, b.exposure),
    haze: m(a.haze, b.haze),
    look: b.look,
    cirrus: m(a.cirrus ?? 0.35, b.cirrus ?? 0.35),
    clouds: [0, 1, 2].map((i) => m(a.clouds?.[i] ?? 0, b.clouds?.[i] ?? 0)),
    wb: a.wb.map((r, i) => r.map((v, j) => m(v, b.wb[i][j]))),
    grade: {
      sun: arr(a.grade?.sun, b.grade?.sun),
      diffuse: arr(a.grade?.diffuse, b.grade?.diffuse),
      sky: [0, 1, 2].map((i) => arr(a.grade?.sky?.[i], b.grade?.sky?.[i])),
    },
  }
}
