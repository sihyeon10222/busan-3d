import {
  Color,
  DataArrayTexture,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  RedFormat,
  RepeatWrapping,
  Vector3,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import type { Pixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { hash3, lum } from '../../../shared/tsl/math'
import {
  Fn,
  abs,
  atan,
  cameraPosition,
  dot,
  exp,
  float,
  floor,
  max,
  mix,
  normalize,
  positionWorldDirection,
  smoothstep,
  texture,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { CITY_SIZE, CLOUD_FLOOR, world } from '../../../shared/tsl/world'
import type { CloudDome } from './cloud-dome'
import { CLOUD, LIT } from './cloud-look'
import { projectSky } from './sky-light-node'
import { WEST, horizonAir, paintSky, threeTerms, type Rgb } from './twilight'

export type TimeKey = 'noon' | 'afternoon' | 'golden' | 'dusk' | 'night'
/** 하늘 배열 그림의 층 순서이기도 하다 */
export const TIMES: TimeKey[] = ['noon', 'afternoon', 'golden', 'dusk', 'night']

export interface TimeInfo {
  label: string
  alt: number
  dir: [number, number, number]
  sun: [number, number, number]
}

const W = 512
const H = 256
/** 지평선 바로 위(약 1.4도)의 행 */
const HORIZON_ROW = 130

/**
 * 보이는 하늘에 곱하는 색 넷(지평선, 6도, 25도, 58도 위)을 잇는 고도(sin)의 매듭. 셰이더와 환경맵이 같은 값을 쓴다.
 * 셋째 단은 8도부터 올라간다. 하늘 화각에 보이는 낮은 하늘(10도 아래)은 가운뎃단의 값 그대로 남는다
 */
const BANDS = { low: [0.02, 0.105], high: [0.14, 0.42], top: [0.4, 0.85] } as const

const ramp = (y: number, lo: number, hi: number) => {
  const t = Math.min(1, Math.max(0, (y - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

/**
 * 시간대마다의 하늘. 해가 떠 있는 시간대는 Blender에서 구운 것이고 해질녘과 밤은 식으로 그린다.
 * 보이는 하늘(cam)은 배열 그림으로 올리고, CPU에서는 반사용 환경맵(보이는 하늘)과 확산용 계수(조명용 하늘)를 만든다.
 */
export class SkyMaps {
  readonly times: Record<TimeKey, TimeInfo>
  readonly cam: DataArrayTexture
  /** 반사용 환경(보이는 하늘)과 확산용 환경(조명용 하늘에 채움빛 색을 곱한 것) */
  readonly env: DataTexture
  readonly fill: DataTexture
  /** 새털구름 한 판(이음매 없는 평면. scripts/web/bake_light.py cirrus) */
  readonly cirrus: DataTexture
  private light: Record<TimeKey, Float32Array>
  private seen: Record<TimeKey, Float32Array>
  /** 온 방향에서 오는 보이는 하늘의 평균(해무가 산란하는 빛). 구름은 빼고 센다 */
  readonly mean = new Color()
  /** 조명용 하늘의 평균 휘도(지평선 아래는 땅에서 되비친 빛). 하늘빛의 세기를 재는 데 쓴다 */
  lightMean = 0
  /** 확산용 환경의 온 방향 평균색(조명용 하늘 x 채움빛 색, 지평선 아래는 땅에서 되비친 빛). 그늘진 면이 받는 빛을 어림하는 데 쓴다 */
  readonly fillMean = new Color()
  /** 구름 밀도장을 줄인 것(한 변 size, CLOUD_FLOOR~1). 환경맵에 구름을 넣는 데 쓴다. 받지 못했으면 비어 있다 */
  private field: { size: number; data: Float32Array } | null = null
  /** 시간대마다 지평선 위 하늘의 평균 휘도. 시간대를 섞을 때 밝기를 고르게 잇는 데 쓴다 */
  readonly level: Record<TimeKey, number>
  /** 시간대마다 수평선 바로 위 하늘의 색(해 쪽으로 돌아간 정도의 세 항)과 해가 있는 쪽의 방위(동, 남) */
  readonly horizon: Record<TimeKey, { toward: [number, number]; far: Rgb; side: Rgb; glow: Rgb }>
  private small = new Float32Array((W / 4) * (H / 4) * 4)

  constructor(look: Container, cirrus: Pixels) {
    this.times = look.head.times as Record<TimeKey, TimeInfo>
    const all = new Uint16Array(W * H * 4 * TIMES.length)
    this.light = {} as Record<TimeKey, Float32Array>
    this.seen = {} as Record<TimeKey, Float32Array>
    this.level = {} as Record<TimeKey, number>
    this.horizon = {} as SkyMaps['horizon']
    TIMES.forEach((k, i) => {
      const f = new Float32Array(W * H * 4)
      this.light[k] = f
      if (k === 'dusk' || k === 'night') {
        const at = i * W * H * 4
        const g = new Float32Array(W * H * 4)
        paintSky(k, W, H, (j, c) => f.set(c, j * 4), 'light')
        paintSky(k, W, H, (j, c) => {
          for (let q = 0; q < 3; q++) {
            g[j * 4 + q] = c[q]
            all[at + j * 4 + q] = DataUtils.toHalfFloat(c[q])
          }
          all[at + j * 4 + 3] = 15360
        })
        this.seen[k] = g
        this.horizon[k] = { toward: WEST, ...horizonAir(k) }
      } else {
        const cam = look.data[`sky_${k}_cam`] as Uint16Array
        all.set(cam, i * W * H * 4)
        const src = look.data[`sky_${k}_light`] as Uint16Array
        const g = new Float32Array(W * H * 4)
        for (let j = 0; j < src.length; j++) {
          f[j] = DataUtils.fromHalfFloat(src[j])
          g[j] = DataUtils.fromHalfFloat(cam[j])
        }
        this.seen[k] = g
        const [x, , z] = this.times[k].dir
        const toward: [number, number] = [x / Math.hypot(x, z), z / Math.hypot(x, z)]
        this.horizon[k] = { toward, ...threeTerms((w) => horizonColor(g, toward, w)) }
      }
      this.level[k] = meanUp(f)
    })
    this.cam = new DataArrayTexture(all, W, H, TIMES.length)
    this.cam.type = HalfFloatType
    this.cam.format = RGBAFormat
    this.cam.wrapS = RepeatWrapping
    this.cam.minFilter = this.cam.magFilter = LinearFilter
    this.cam.needsUpdate = true
    dropPixels(this.cam)
    const equirect = () => {
      const t = new DataTexture(new Uint16Array(W * H * 4), W, H, RGBAFormat, HalfFloatType)
      t.mapping = EquirectangularReflectionMapping
      t.minFilter = t.magFilter = LinearFilter
      t.wrapS = RepeatWrapping
      return t
    }
    this.env = equirect()
    this.fill = equirect()
    this.cirrus = new DataTexture(
      Uint8Array.from({ length: cirrus.width * cirrus.height }, (_, i) => cirrus.pixels[i * 4]),
      cirrus.width,
      cirrus.height,
      RedFormat,
    )
    this.cirrus.wrapS = this.cirrus.wrapT = RepeatWrapping
    this.cirrus.generateMipmaps = true
    this.cirrus.minFilter = LinearMipmapLinearFilter
    this.cirrus.magFilter = LinearFilter
    this.cirrus.anisotropy = 4
    this.cirrus.unpackAlignment = 1
    this.cirrus.needsUpdate = true
    dropPixels(this.cirrus)
  }

  /** 구름 밀도장(회색 그림)을 넘겨받는다. */
  setClouds(p: Pixels) {
    const data = new Float32Array(p.width * p.height)
    for (let i = 0; i < data.length; i++) data[i] = CLOUD_FLOOR + (p.pixels[i * 4] / 255) * (1 - CLOUD_FLOOR)
    this.field = { size: p.width, data }
  }

  /** 도시 한가운데에서 본 방향(고도 e도, 열 x)의 구름: 덮은 정도와 두께. 셰이더의 구름과 같은 장, 같은 식이다. */
  private cloudAt(e: number, x: number, height: number, cover: number): [number, number] {
    const f = this.field
    if (!f || cover <= 0 || e < 10) return [0, 0]
    const el = (e * Math.PI) / 180
    const t = height / Math.sin(el)
    const a = ((x + 0.5) / W - 0.5) * 2 * Math.PI
    const u = ((((Math.cos(a) * Math.cos(el) * t) / CITY_SIZE + 0.5) % 1) + 1) % 1
    const v = ((((Math.sin(a) * Math.cos(el) * t) / CITY_SIZE + 0.5) % 1) + 1) % 1
    const n = f.data[Math.min(f.size - 1, Math.floor(v * f.size)) * f.size + Math.min(f.size - 1, Math.floor(u * f.size))]
    const ramp = (lo: number, hi: number) => {
      const k = Math.min(1, Math.max(0, (n - lo) / (hi - lo)))
      return k * k * (3 - 2 * k)
    }
    // 문턱을 넘은 몫을 덮는 비율로 나눠, 덮는 양이 달라도 가장자리와 속의 비가 같다(cloud-dome.ts의 heap)
    return [ramp(1 - cover * 0.95, 1 - cover * 0.5) * Math.exp(-t / CLOUD.reach), ramp(1 - cover * 0.7, 1)]
  }

  /** 방향의 하늘빛(조명용)을 읽는다. */
  sample(k: TimeKey, dir: Vector3) {
    const u = Math.floor(((Math.atan2(dir.z, dir.x) / (2 * Math.PI) + 1.5) % 1) * W)
    const v = Math.min(H - 1, Math.floor((Math.asin(Math.max(-1, Math.min(1, dir.y))) / Math.PI + 0.5) * H))
    const i = (v * W + u) * 4
    const a = this.light[k]
    return new Color(a[i], a[i + 1], a[i + 2])
  }

  /**
   * 두 시간대를 섞어 반사용 환경맵과 확산용 계수를 만든다. 지평선 아래는 땅에서 되비친 빛으로 채운다(경로 추적의 간접광 대신).
   * 반사는 눈에 보이는 하늘(cam x shown)을 비춰야 유리와 물에 비친 하늘이 실제 하늘보다 밝지 않다.
   * 확산은 조명용 하늘(light x fill)에서 구한다. shown = 지평선·6도·25도·58도 위의 배율, fill = 하늘빛에 곱하는 색.
   */
  blendEnv(
    a: TimeKey,
    b: TimeKey,
    [wa, wb]: [number, number],
    shown: [Color, Color, Color, Color],
    fill: Color,
    floor: Color,
    cloud: { height: number; cover: number; tone: (sky: Color) => { bright: Color; dark: Color } },
  ) {
    const p = this.seen[a]
    const q = this.seen[b]
    const lp = this.light[a]
    const lq = this.light[b]
    const out = this.env.image.data as Uint16Array
    const soft = this.fill.image.data as Uint16Array
    this.small.fill(0)
    let area = 0
    let lit = 0
    const fl = [floor.r, floor.g, floor.b]
    const fi = [fill.r, fill.g, fill.b]
    const Y = [0.2126, 0.7152, 0.0722]
    const sh = [0, 0, 0]
    const tone = shown.map((c) => c.toArray())
    const grade = (e: number) => {
      const y = Math.sin((Math.max(e, 0) * Math.PI) / 180)
      const lo = ramp(y, ...BANDS.low)
      const hi = ramp(y, ...BANDS.high)
      const top = ramp(y, ...BANDS.top)
      for (let k = 0; k < 3; k++) sh[k] = ((tone[0][k] * (1 - lo) + tone[1][k] * lo) * (1 - hi) + tone[2][k] * hi) * (1 - top) + tone[3][k] * top
    }
    // 물과 먼 땅에 비치는 것은 지평선 바로 위의 하늘이다
    grade(((HORIZON_ROW + 0.5) / H - 0.5) * 180)
    const low = [...sh]
    /*
     * 구름의 색은 맑은 하늘의 평균에서 정한다. 구름이 든 평균(앞서 구운 world.hazeSky)에서 정하면 앞 시간대의 값에 기대게 되어,
     * 낮에서 해질녘으로 건너뛴 직후에는 낮의 밝기로 칠한 구름이 환경맵에 들어 장면 전체를 하얗게 밝힌다.
     */
    const clear = [0, 0, 0]
    let clearArea = 0
    for (let y = 0; y < H; y += 2) {
      const e = ((y + 0.5) / H - 0.5) * 180
      const dw = Math.cos((e * Math.PI) / 180)
      const below = Math.min(1, Math.max(0, (-0.5 - e) / 3))
      const up = Math.min(H - 1, Math.max(HORIZON_ROW, H - 1 - y)) * W
      const fade = Math.exp(Math.min(0, e) / 9)
      grade(e)
      for (let x = 0; x < W; x += 4) {
        const i = (y * W + x) * 4
        for (let k = 0; k < 3; k++) {
          const h = (up + x) * 4 + k
          const mirror = fl[k] + ((p[h] * wa + q[h] * wb) * low[k] * 0.4 - fl[k]) * fade
          clear[k] += ((p[i + k] * wa + q[i + k] * wb) * sh[k] * (1 - below) + Math.max(fl[k], mirror) * below) * dw
        }
        clearArea += dw
      }
    }
    this.mean.setRGB(clear[0] / clearArea, clear[1] / clearArea, clear[2] / clearArea)
    const puff = cloud.tone(this.mean)
    const cb = puff.bright.toArray()
    const cd = puff.dark.toArray()
    const soften = [0, 0, 0]
    for (let y = 0; y < H; y++) {
      const e = ((y + 0.5) / H - 0.5) * 180
      const dw = Math.cos((e * Math.PI) / 180)
      area += dw * W
      const below = Math.min(1, Math.max(0, (-0.5 - e) / 3))
      grade(e)
      // 지평선 바로 아래로 향한 반사는 바다와 먼 땅에 비친 하늘을 본다
      // 바다는 내려다보는 각만큼 위쪽의 하늘을 비춘다. 가파를수록 덜 비친다
      const up = Math.min(H - 1, Math.max(HORIZON_ROW, H - 1 - y)) * W
      const fade = Math.exp(Math.min(0, e) / 9)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4
        const [over, thick] = this.cloudAt(e, x, cloud.height, cloud.cover)
        for (let k = 0; k < 3; k++) {
          const white = cb[k] + (cd[k] - cb[k]) * thick * 0.85
          const sky = (p[i + k] * wa + q[i + k] * wb) * sh[k] * (1 - over) + white * over
          const h = (up + x) * 4 + k
          const mirror = fl[k] + ((p[h] * wa + q[h] * wb) * low[k] * 0.4 - fl[k]) * fade
          const v = sky * (1 - below) + Math.max(fl[k], mirror) * below
          const diffuse = (lp[i + k] * wa + lq[i + k] * wb) * fi[k] * (1 - over) + white * over
          this.small[((y >> 2) * (W / 4) + (x >> 2)) * 4 + k] += diffuse / 16
          out[i + k] = DataUtils.toHalfFloat(v)
          const d = diffuse * (1 - below) + fl[k] * below
          soft[i + k] = DataUtils.toHalfFloat(d)
          lit += d * Y[k] * dw
          soften[k] += d * dw
        }
        out[i + 3] = soft[i + 3] = 15360
      }
    }
    this.lightMean = lit / area
    this.fillMean.setRGB(soften[0] / area, soften[1] / area, soften[2] / area)
    projectSky(this.small, W / 4, H / 4)
    this.env.needsUpdate = this.fill.needsUpdate = true
  }
}

/**
 * 수평선 바로 위(고도 0.4~1도) 하늘의 색. w = 1이면 해 쪽, 0이면 반대쪽, 0.5면 양옆의 평균. 방위 ±8도를 고르게 읽는다.
 * 하늘 셰이더가 지평선 아래에서 되풀이해 읽는 행과 같아야 공기에 다 잠긴 먼 곳이 하늘의 아랫단과 이어진다.
 */
const horizonColor = (px: Float32Array, toward: [number, number], w: number): Rgb => {
  const out: Rgb = [0, 0, 0]
  const turns = w === 0.5 ? [90, -90] : [w === 1 ? 0 : 180]
  let n = 0
  for (const turn of turns)
    for (let spread = -8; spread <= 8; spread += 2) {
      const a = ((turn + spread) * Math.PI) / 180
      const x = toward[0] * Math.cos(a) - toward[1] * Math.sin(a)
      const z = toward[0] * Math.sin(a) + toward[1] * Math.cos(a)
      const col = Math.floor(((Math.atan2(z, x) / (2 * Math.PI) + 1.5) % 1) * W)
      for (const row of [H / 2, H / 2 + 1]) {
        for (let k = 0; k < 3; k++) out[k] += px[(row * W + col) * 4 + k]
        n++
      }
    }
  return out.map((v) => v / n) as Rgb
}

/** 지평선 위 하늘의 평균 휘도(입체각으로 무게를 준다) */
const meanUp = (px: Float32Array) => {
  let sum = 0
  let area = 0
  for (let y = H >> 1; y < H; y++) {
    const dw = Math.cos(((y + 0.5) / H - 0.5) * Math.PI)
    for (let x = 0; x < W; x += 4) {
      const i = (y * W + x) * 4
      sum += (px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722) * dw
      area += dw
    }
  }
  return sum / area
}

export const skyUniforms = {
  a: uniform(1),
  b: uniform(1),
  /** 두 시간대의 하늘에 곱하는 무게 */
  wa: uniform(0),
  wb: uniform(1),
  /** 새털구름의 세기 */
  cirrus: uniform(0.3),
  sunColor: uniform(new Color(3.2, 2.2, 1.1)),
  /** 보이는 하늘에 곱하는 색(지평선, 6도, 25도, 58도 위) */
  low: uniform(new Color(1, 1, 1)),
  mid: uniform(new Color(1, 1, 1)),
  high: uniform(new Color(1, 1, 1)),
  top: uniform(new Color(1, 1, 1)),
}

/** 새털구름의 높이(m)와 그림 한 판이 덮는 변(m), 바람에 흐르는 빠르기(뭉게구름에 대한 비) */
const CIRRUS = { height: 8000, tile: 46000, wind: 1.7 }

/** 배경: 구운 하늘 + 새털구름 + 뭉게구름 + 해 + 별. */
export const createSkyNode = (cam: DataArrayTexture, cirrus: DataTexture, dome: CloudDome | null): N =>
  Fn(() => {
    const d = normalize(positionWorldDirection).toVar()
    const uv = vec2(
      atan(d.z, d.x)
        .div(2 * Math.PI)
        .add(0.5),
      d.y.clamp(-1, 1).asin().div(Math.PI).add(0.5),
    )
    // 가까운 두 시간대만 읽는다. 지평선 바로 아래도 하늘색으로 둬 먼바다 끝에 띠가 생기지 않게 한다
    const at = vec2(uv.x, max(uv.y, 0.5015))
    const s = texture(cam, at).depth(skyUniforms.a).level(0).rgb.mul(skyUniforms.wa).add(texture(cam, at).depth(skyUniforms.b).level(0).rgb.mul(skyUniforms.wb))
    const lower = mix(mix(vec3(skyUniforms.low), vec3(skyUniforms.mid), smoothstep(...BANDS.low, d.y)), vec3(skyUniforms.high), smoothstep(...BANDS.high, d.y))
    const grade = mix(lower, vec3(skyUniforms.top), smoothstep(...BANDS.top, d.y))
    const base = s.mul(grade).toVar()
    const c = dot(d, vec3(world.sunDir))
    // 새털구름은 높은 평면이다. 시선이 그 평면과 만나는 자리의 얼음 줄기를 읽는다. 낮은 고도에서는 눌려 가로로 눕고 공기에 묻힌다
    const lift = float(CIRRUS.height).sub(cameraPosition.y).div(d.y.max(0.02))
    const ice = cameraPosition.xz
      .add(d.xz.mul(lift))
      .div(CIRRUS.tile)
      .add(world.cloud.drift.mul((CITY_SIZE / CIRRUS.tile) * CIRRUS.wind))
    const cloud = texture(cirrus, ice)
      .r.mul(skyUniforms.cirrus)
      .mul(smoothstep(0.03, 0.22, d.y))
      .toVar()
    // 얇은 얼음 구름은 해를 앞으로 흩는다. 해 쪽이 밝고 등지면 흐릿하다
    const veil = vec3(1.45, 1.36, 1.26)
      .mul(lum(base))
      .add(vec3(skyUniforms.sunColor).mul(world.sunUp).mul(c.max(0).pow(4).mul(0.05).add(0.028)))
    base.assign(mix(base, veil, cloud))
    const puff = vec4(0).toVar()
    if (dome) {
      puff.assign(dome.read(d))
      // 돔의 값은 알파를 곱해 둔 것이다: R = 해를 받은 빛의 절반, G = 하늘빛을 받은 정도
      const lit = vec3(skyUniforms.sunColor)
        .mul(puff.r.mul(2 * LIT.sun))
        // 구름 속에서 여러 번 흩은 하늘빛은 파랑이 옅어진다. 그대로 쓰면 밑면이 남색이 된다
        .add(mix(vec3(world.hazeSky), vec3(lum(world.hazeSky).mul(1.12)), 0.5).mul(puff.g.mul(LIT.sky)))
      base.assign(base.mul(puff.a.oneMinus()).add(lit))
    }
    const disc = smoothstep(0.999985, 0.999993, c).mul(18).mul(puff.a.oneMinus())
    const glow = exp(c.sub(1).mul(2600))
      .mul(0.35)
      .add(exp(c.sub(1).mul(160)).mul(0.05))
    // 두꺼운 구름이 해를 가리면 해무리도 거의 사라진다. 테두리의 빛은 구름의 색에 이미 들어 있다
    base.addAssign(
      vec3(skyUniforms.sunColor)
        .mul(disc.add(glow.mul(puff.a.mul(0.85).oneMinus())))
        .mul(world.sunUp),
    )
    // 별: 도시의 밤하늘에는 밝은 것 몇십 개만 보이고, 낮은 하늘에서는 불빛에 묻힌다
    const g = d.mul(210)
    const cell = floor(g)
    const h = hash3(uvec3(uint(cell.x.add(512)), uint(cell.y.add(512)), uint(cell.z.add(512))))
    const star = smoothstep(0.3, 0, g.sub(cell).sub(0.5).length())
      .mul(smoothstep(0.984, 1, h.x))
      .mul(smoothstep(0.12, 0.7, d.y))
    base.addAssign(
      vec3(1, 0.96, 0.9).mul(
        star
          .mul(h.y.pow(3))
          .mul(0.0042)
          .mul(smoothstep(0.8, 1, world.night))
          .mul(cloud.oneMinus())
          .mul(puff.a.oneMinus()),
      ),
    )
    return vec3(abs(base)).add(float(0))
  })()
