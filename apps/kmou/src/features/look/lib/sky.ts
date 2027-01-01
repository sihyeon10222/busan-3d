import {
  Color,
  DataArrayTexture,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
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
  cos,
  dot,
  exp,
  float,
  floor,
  max,
  mix,
  normalize,
  positionWorldDirection,
  sin,
  smoothstep,
  texture,
  uint,
  uniform,
  uv,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import type { CloudDome } from './cloud-dome'
import { floorLight, projectSky } from './sky-light-node'
import { paintSky } from './twilight'

export type TimeKey = 'noon' | 'golden' | 'dusk' | 'night'
export const TIMES: TimeKey[] = ['noon', 'golden', 'dusk', 'night']

export interface TimeInfo {
  label: string
  alt: number
  dir: [number, number, number]
  sun: [number, number, number]
}

/**
 * 늦은 오후의 해 고도(도). 하늘 자료의 7도로는 눈높이의 캠퍼스가 거의 다 그늘에 잠긴다. 빛의 색은 그대로 둔다.
 * 구운 그늘(scripts/bake_shade.py의 GOLDEN_ALT)과 같아야 먼 그늘이 가까운 그림자와 이어진다
 */
export const GOLDEN_ALT = 11

const W = 512
const H = 256
/** 지평선 바로 위(약 1.4도)의 행 */
const HORIZON_ROW = 130

/** Blender에서 구운 네 시간대의 하늘. 보이는 하늘(cam)은 배열 그림, 조명용(light)은 CPU에서 섞어 환경맵을 만든다. */
export class SkyMaps {
  readonly times: Record<TimeKey, TimeInfo>
  readonly cam: DataArrayTexture
  readonly env: DataTexture
  /** 새털구름 세 벌(행은 지평선에서 천정까지). 원본의 구름 식을 Blender로 구운 것이라 보는 방향마다 원본과 같은 구름이 뜬다 */
  readonly clouds: DataTexture
  private light: Record<TimeKey, Float32Array>
  /** 온 방향에서 오는 하늘빛의 평균(해무가 산란하는 빛) */
  readonly mean = new Color()
  /** 시간대마다 지평선 위 하늘의 평균 휘도. 시간대를 섞을 때 밝기를 고르게 잇는 데 쓴다 */
  readonly level: Record<TimeKey, number>
  /** 시간대마다 지평선 위 하늘의 평균색. 구름의 그늘진 쪽이 받는 빛 */
  readonly up = {} as Record<TimeKey, Color>
  private small = new Float32Array((W / 4) * (H / 4) * 4)

  constructor(look: Container, clouds: Pixels) {
    this.times = { ...(look.head.times as Record<TimeKey, TimeInfo>) }
    const g = this.times.golden
    const [x, , z] = g.dir
    const flat = Math.cos((GOLDEN_ALT * Math.PI) / 180) / Math.hypot(x, z)
    this.times.golden = { ...g, alt: GOLDEN_ALT, dir: [x * flat, Math.sin((GOLDEN_ALT * Math.PI) / 180), z * flat] }
    const all = new Uint16Array(W * H * 4 * TIMES.length)
    const sunAt = Math.atan2(z, x)
    this.light = {} as Record<TimeKey, Float32Array>
    this.level = {} as Record<TimeKey, number>
    TIMES.forEach((k, i) => {
      const f = new Float32Array(W * H * 4)
      this.light[k] = f
      if (k === 'dusk' || k === 'night') {
        const at = i * W * H * 4
        paintSky(k, W, H, (j, c) => {
          for (let q = 0; q < 3; q++) {
            f[j * 4 + q] = c[q]
            all[at + j * 4 + q] = DataUtils.toHalfFloat(c[q])
          }
          all[at + j * 4 + 3] = 15360
        })
      } else {
        const seen = look.data[`sky_${k}_cam`] as Uint16Array
        const src = look.data[`sky_${k}_light`] as Uint16Array
        for (let j = 0; j < src.length; j++) f[j] = DataUtils.fromHalfFloat(src[j])
        if (k === 'golden') {
          raiseSun(f, sunAt, g.alt, GOLDEN_ALT)
          const c = Float32Array.from(seen, (v) => DataUtils.fromHalfFloat(v))
          raiseSun(c, sunAt, g.alt, GOLDEN_ALT)
          c.forEach((v, j) => (all[i * W * H * 4 + j] = DataUtils.toHalfFloat(v)))
        } else all.set(seen, i * W * H * 4)
      }
      const up = meanUp(f)
      this.up[k] = new Color(...up)
      this.level[k] = up[0] * 0.2126 + up[1] * 0.7152 + up[2] * 0.0722
    })
    this.cam = new DataArrayTexture(all, W, H, TIMES.length)
    this.cam.type = HalfFloatType
    this.cam.format = RGBAFormat
    this.cam.wrapS = RepeatWrapping
    this.cam.minFilter = this.cam.magFilter = LinearFilter
    this.cam.needsUpdate = true
    dropPixels(this.cam)
    this.env = new DataTexture(new Uint16Array(W * H * 4), W, H, RGBAFormat, HalfFloatType)
    this.env.mapping = EquirectangularReflectionMapping
    this.env.minFilter = this.env.magFilter = LinearFilter
    this.env.wrapS = RepeatWrapping
    this.clouds = new DataTexture(new Uint8Array(clouds.pixels.buffer), clouds.width, clouds.height, RGBAFormat)
    this.clouds.wrapS = RepeatWrapping
    this.clouds.minFilter = this.clouds.magFilter = LinearFilter
    this.clouds.needsUpdate = true
    dropPixels(this.clouds)
  }

  /** 방향의 하늘빛(조명용)을 읽는다. */
  sample(k: TimeKey, dir: Vector3) {
    const u = Math.floor(((Math.atan2(dir.z, dir.x) / (2 * Math.PI) + 1.5) % 1) * W)
    const v = Math.min(H - 1, Math.floor((Math.asin(Math.max(-1, Math.min(1, dir.y))) / Math.PI + 0.5) * H))
    const i = (v * W + u) * 4
    const a = this.light[k]
    return new Color(a[i], a[i + 1], a[i + 2])
  }

  /** 두 시간대를 섞고, 지평선 아래는 땅에서 되비친 빛으로 채운다(경로 추적의 간접광 대신). */
  blendEnv(a: TimeKey, b: TimeKey, [wa, wb]: [number, number], tint: Color, floor: Color, puff: { cover: number; color: Color }) {
    const p = this.light[a]
    const q = this.light[b]
    const out = this.env.image.data as Uint16Array
    const sum = [0, 0, 0]
    this.small.fill(0)
    let area = 0
    const fl = [floor.r, floor.g, floor.b]
    const tn = [tint.r, tint.g, tint.b]
    const pf = [puff.color.r, puff.color.g, puff.color.b]
    for (let y = 0; y < H; y++) {
      const e = ((y + 0.5) / H - 0.5) * 180
      const dw = Math.cos((e * Math.PI) / 180)
      area += dw * W
      const below = Math.min(1, Math.max(0, (-0.5 - e) / 3))
      // 비스듬히 볼수록 구름의 옆면까지 보여 하늘을 더 덮는다. 지평선에서는 공기에 묻힌다
      const s = Math.sin((Math.max(e, 0) * Math.PI) / 180)
      const over = (1 - (1 - puff.cover) ** (0.6 + 0.4 / Math.max(s, 0.25))) * Math.exp(-0.06 / Math.max(s, 0.01))
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4
        for (let k = 0; k < 3; k++) {
          const sky = (p[i + k] * wa + q[i + k] * wb) * tn[k]
          // 지평선 바로 아래로 향한 반사는 바다와 먼 땅에 비친 하늘을 본다
          // 바다는 내려다보는 각만큼 위쪽의 하늘을 비춘다. 가파를수록 덜 비친다
          const h = (Math.min(H - 1, Math.max(HORIZON_ROW, H - 1 - y)) * W + x) * 4 + k
          const mirror = fl[k] + ((p[h] * wa + q[h] * wb) * tn[k] * 0.4 - fl[k]) * Math.exp(Math.min(0, e) / 9)
          const v = sky * (1 - below) + Math.max(fl[k], mirror) * below
          this.small[((y >> 2) * (W / 4) + (x >> 2)) * 4 + k] += (sky + (pf[k] - sky) * over) / 16
          out[i + k] = DataUtils.toHalfFloat(v)
          sum[k] += v * dw
        }
        out[i + 3] = 15360
      }
    }
    this.mean.setRGB(sum[0] / area, sum[1] / area, sum[2] / area)
    projectSky(this.small, W / 4, H / 4)
    floorLight.value.copy(floor)
    this.env.needsUpdate = true
  }
}

/** 해를 올려도 하늘이 그대로인 높이(도) */
const UNMOVED = 42
/**
 * 구운 하늘의 해 둘레를 옛 고도에서 새 고도로 끌어올린다. 해만 옮기면 가장 밝은 하늘이 해의 4도 아래에 남아 빛무리가 어긋난다.
 * 해가 있는 방위에서만 늘이고, 지평선과 높은 하늘은 제자리에 둔다
 */
export const raiseSun = (px: Float32Array, azimuth: number, from: number, to: number) => {
  const was = px.slice()
  const top = Math.ceil((UNMOVED / 180 + 0.5) * H)
  for (let x = 0; x < W; x++) {
    const a = ((x + 0.5) / W - 0.5) * 2 * Math.PI - azimuth
    const k = Math.max(0, Math.cos(a)) ** 1.5
    if (k <= 0) continue
    for (let y = H / 2; y < top; y++) {
      const e = ((y + 0.5) / H - 0.5) * 180
      const src = e < to ? (e * from) / to : from + ((e - to) * (UNMOVED - from)) / (UNMOVED - to)
      const v = ((e + (src - e) * k) / 180 + 0.5) * H - 0.5
      const j = Math.max(H / 2, Math.floor(v))
      const t = Math.min(1, Math.max(0, v - j))
      for (let q = 0; q < 3; q++) px[(y * W + x) * 4 + q] = was[(j * W + x) * 4 + q] * (1 - t) + was[((j + 1) * W + x) * 4 + q] * t
    }
  }
}

/** 지평선 위 하늘의 평균색(입체각으로 무게를 준다) */
const meanUp = (px: Float32Array): [number, number, number] => {
  const sum: [number, number, number] = [0, 0, 0]
  let area = 0
  for (let y = H >> 1; y < H; y++) {
    const dw = Math.cos(((y + 0.5) / H - 0.5) * Math.PI)
    for (let x = 0; x < W; x += 4) {
      const i = (y * W + x) * 4
      for (let k = 0; k < 3; k++) sum[k] += px[i + k] * dw
      area += dw
    }
  }
  return [sum[0] / area, sum[1] / area, sum[2] / area]
}

export const skyUniforms = {
  a: uniform(1),
  b: uniform(1),
  /** 두 시간대의 하늘에 곱하는 무게 */
  wa: uniform(0),
  wb: uniform(1),
  /** 구름 무늬 세 벌의 몫 x 세기 */
  clouds: uniform(new Vector3(0.35, 0, 0)),
  sunColor: uniform(new Color(3.2, 2.2, 1.1)),
  /** 화각마다의 연출 색(지평선, 중간, 천정) */
  low: uniform(new Color(1, 1, 1)),
  mid: uniform(new Color(1, 1, 1)),
  high: uniform(new Color(1, 1, 1)),
}

/** 방향 -> 등장방형 그림의 자리 */
const equirect = (d: N): N =>
  vec2(
    atan(d.z, d.x)
      .div(2 * Math.PI)
      .add(0.5),
    d.y.clamp(-1, 1).asin().div(Math.PI).add(0.5),
  )

/** 화각마다의 하늘 연출색 */
const tinted = (y: N): N =>
  mix(mix(vec3(skyUniforms.low), vec3(skyUniforms.mid), smoothstep(0.02, 0.105, y)), vec3(skyUniforms.high), smoothstep(0.105, 0.42, y))

/** 맑은 하늘. 층(시간대) 하나를 읽는다. 지평선 바로 아래도 하늘색으로 둬 먼바다 끝에 띠가 생기지 않게 한다 */
const clearSky = (cam: DataArrayTexture, layer: N, d: N, lowest = 0.5015): N => {
  const uv = equirect(d)
  return texture(cam, vec2(uv.x, max(uv.y, lowest)))
    .depth(layer)
    .level(0)
    .rgb.mul(tinted(d.y))
}

/** 해 둘레의 습한 공기가 앞으로 흩는 빛. 해에서 먼 쪽일수록 옅다 */
export const sunGlow = (c: N): N =>
  exp(c.sub(1).mul(900))
    .mul(0.1)
    .add(exp(c.sub(1).mul(60)).mul(0.028))
    .add(exp(c.sub(1).mul(9)).mul(0.009))

/** 공기에 다 잠긴 먼 곳의 색: 그 방위의 지평선 하늘. 땅과 바다와 구름이 모두 이 색으로 물러나야 하늘과의 사이에 띠가 지지 않는다 */
export const createAir = (cam: DataArrayTexture): N =>
  Fn(([d]: N[]) => {
    const flat = normalize(vec3(d.x, 0.0001, d.z))
    const read = (layer: N) => clearSky(cam, layer, flat, 0.511)
    return read(skyUniforms.a).mul(skyUniforms.wa).add(read(skyUniforms.b).mul(skyUniforms.wb))
  })

/** 배경: 구운 하늘 + 새털구름 + 뭉게구름과 높은 구름 + 해 + 별. */
export const createSkyNode = (cam: DataArrayTexture, cirrus: DataTexture, dome: CloudDome | null): N =>
  Fn(() => {
    const d = normalize(positionWorldDirection).toVar()
    const c = dot(d, vec3(world.sunDir)).toVar()
    // atan의 이음매에서 밉이 튀지 않게 밉 없이 읽는다
    const thin = dot(texture(cirrus, vec2(equirect(d).x, max(d.y.asin().div(Math.PI / 2), 0.001))).level(0).rgb, vec3(skyUniforms.clouds)).toVar()
    const halo = vec3(skyUniforms.sunColor).mul(sunGlow(c)).mul(world.sunUp).toVar()
    const eye = vec3(dome ? dome.eye : cameraPosition)
    const flat = normalize(vec3(d.x, 0.0001, d.z)).toVar()
    const veil = float(1).toVar()
    const layer = (i: 0 | 1, at: N, share: N): N => {
      const clear = clearSky(cam, at, d)
      const wisp = mix(clear, vec3(1.45, 1.36, 1.26).mul(lum(clear)), thin)
      if (!dome) return wisp.mul(share)
      const seen = dome.over(i, d, eye, wisp, clearSky(cam, at, flat, 0.511)).toVar()
      veil.subAssign(seen.a.mul(dome.weights[i ? 'y' : 'x']))
      return seen.rgb.mul(share)
    }
    const base = layer(0, skyUniforms.a, skyUniforms.wa).toVar()
    base.addAssign(layer(1, skyUniforms.b, skyUniforms.wb))
    veil.assign(veil.clamp(0, 1))
    const disc = smoothstep(0.999985, 0.999993, c).mul(18)
    base.addAssign(halo.mul(veil.mul(0.75).add(0.25)))
    base.addAssign(vec3(skyUniforms.sunColor).mul(disc).mul(world.sunUp).mul(veil.pow(3)))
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
          .mul(veil.pow(4))
          .mul(thin.oneMinus()),
      ),
    )
    return vec3(abs(base)).add(float(0))
  })()

/** 유리와 물이 비추는 환경: CPU에서 섞은 맑은 하늘(env) 위에 구름을 얹는다 */
export const createCloudyEnv = (env: DataTexture, dome: CloudDome): N =>
  Fn(() => {
    const at = uv()
    const az = at.x.sub(0.5).mul(2 * Math.PI)
    const el = at.y.sub(0.5).mul(Math.PI)
    const d = vec3(cos(az).mul(cos(el)), sin(el), sin(az).mul(cos(el))).toVar()
    const clear = texture(env, at).level(0).rgb.toVar()
    const air = texture(env, vec2(at.x, 0.515)).level(0).rgb.toVar()
    const w = vec2(dome.weights)
    const eye = vec3(dome.eye)
    const cloudy = dome
      .over(0, d, eye, clear, air)
      .rgb.mul(w.x)
      .add(dome.over(1, d, eye, clear, air).rgb.mul(w.y))
    return vec4(mix(clear, cloudy.div(w.x.add(w.y).max(1e-6)), smoothstep(0, 0.01, d.y)), 1)
  })()
