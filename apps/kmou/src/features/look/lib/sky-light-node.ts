import { Color, Node, Vector3, type NodeBuilder, type Texture } from 'three/webgpu'
import { surroundings } from '../../../shared/tsl/surroundings'
import {
  Fn,
  If,
  dot,
  float,
  max,
  mix,
  normalWorld,
  pmremTexture,
  positionWorld,
  smoothstep,
  uniform,
  uniformArray,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { besideWall, skyBands, sunnyAround, world } from '../../../shared/tsl/world'

const BANDS = 2
/** 하늘을 고도 20도에서 둘로 나눈 띠마다의 구면조화 9계수(복사조도용). */
const coefficients = uniformArray(Array.from({ length: 9 * BANDS }, () => new Vector3()))
/** 땅이 되비추는 빛의 휘도 */
export const floorLight = uniform(new Color(0.03, 0.03, 0.03))

/** 시간대가 섞이는 동안, 마지막으로 구운 하늘에 곱하는 밝기. 다 섞이면 1 */
export const skyLevel = uniform(1)

/** 띠의 경계. scripts/web/bake_global.py의 shade()와 같은 값이어야 한다. */
const CUT = (20 * Math.PI) / 180

/** 둘레의 벽이 되비추는 빛이 땅(반사율 0.16)이 되비추는 빛의 몇 배인지. 건물의 벽은 땅보다 밝은 색이다 */
const WALLS = 1.4

/** 볕을 되비추는 땅과 벽의 평균 반사율. 땅은 아스팔트와 풀, 벽은 콘크리트와 타일, 잎이 섞인 값 */
const GROUND = [0.19, 0.172, 0.13] as const
const WALL = [0.4, 0.36, 0.3] as const
/** 둘레의 벽 가운데 해를 마주 보고 볕이 닿는 몫(어림) */
const ACROSS = 0.2

const irradiance = (band: number, n: N): N => {
  const c = (i: number) => vec3(coefficients.element(band * 9 + i))
  const { x, y, z } = n
  const sum = c(0)
    .add(c(1).mul(y))
    .add(c(2).mul(z))
    .add(c(3).mul(x))
    .add(c(4).mul(x.mul(y)))
    .add(c(5).mul(y.mul(z)))
    .add(c(6).mul(z.mul(z).mul(3).sub(1)))
    .add(c(7).mul(x.mul(z)))
    .add(c(8).mul(x.mul(x).sub(y.mul(y))))
  return max(sum, 0)
}

/** 등장방형 하늘(아래 행부터, 지평선 위만 쓴다)에서 띠별 계수를 구한다. */
export const projectSky = (px: Float32Array, w: number, h: number) => {
  const out = coefficients.array as Vector3[]
  // 기저 정규화 상수의 제곱 x 코사인 로브의 계수(pi, 2pi/3, pi/4)
  const P = Math.PI
  const k = [1 / 4, 1 / 2, 1 / 2, 1 / 2, 15 / 16, 15 / 16, 5 / 64, 15 / 16, 15 / 64]
  const s = Array.from({ length: 9 * BANDS }, () => new Vector3())
  for (let j = h >> 1; j < h; j++) {
    const e = ((j + 0.5) / h - 0.5) * P
    const dw = Math.cos(e) * (P / h) * ((2 * P) / w)
    const band = e < CUT ? 0 : 1
    for (let i = 0; i < w; i++) {
      const a = ((i + 0.5) / w - 0.5) * 2 * P
      const x = Math.cos(e) * Math.cos(a)
      const y = Math.sin(e)
      const z = Math.cos(e) * Math.sin(a)
      const o = (j * w + i) * 4
      const c = new Vector3(px[o], px[o + 1], px[o + 2]).multiplyScalar(dw)
      const b = [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y]
      for (let q = 0; q < 9; q++) s[band * 9 + q].addScaledVector(c, b[q])
    }
  }
  s.forEach((v, q) => out[q].copy(v).multiplyScalar(k[q % 9]))
}

/** 같은 계수의 숫자판(시험용). 두 띠를 합친 복사조도. */
export const evaluateSky = (n: Vector3) => {
  const c = coefficients.array as Vector3[]
  const { x, y, z } = n
  const b = [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y]
  return c.reduce((t, v, i) => t.addScaledVector(v, b[i % 9]), new Vector3())
}

/**
 * 하늘의 빛. 확산은 두 띠를 따로 가린 뒤 더하고, 반사는 PMREM을 반사 방향의 띠로 가린다.
 * 골목에서는 희고 밝은 지평선이 막히고 푸른 천정만 남아, 재질마다 가림(AO)을 곱하는 것과 달리 색까지 맞는다.
 */
export class SkyLightNode extends Node {
  static get type() {
    return 'SkyLightNode'
  }

  /**
   * open을 주면 범위 그림의 하늘 보임 대신 그 값(x = 지평선 쪽, y = 그 위)으로 가린다.
   * 실내는 지붕 아래라 범위 그림으로는 하늘이 열린 것으로 읽힌다. 실내 재질이 구워 둔 값을 넘긴다.
   * indoor면 open이 "막힘 없는 수평면이 받는 하늘빛에 견준 몫"이다(면의 방향과 되비침까지 구워져 있다).
   * around면 매끈한 면의 반사에 맞은편 건물과 땅을 얹는다. 그림을 더 묶으므로 이미 그 그림들을 읽는 재질만 켠다.
   * 그래서 면의 방향으로 하늘을 다시 읽지 않고 위를 본 면의 값에 곱하며, 반사도 그 몫만큼만 남긴다.
   */
  constructor(
    readonly map: Texture,
    private readonly open: N = null,
    private readonly indoor = false,
    private readonly around = false,
  ) {
    super('vec3')
  }

  override setup(builder: NodeBuilder) {
    const { getUV, getTextureLevel } = (builder as unknown as { context: { getUV(n: unknown, b: unknown): N; getTextureLevel(n: unknown): N } }).context
    const dir = getUV(this, builder)
    const open = this.open ?? skyBands(besideWall)
    if (dir === normalWorld && this.indoor) {
      const up = vec3(0, 1, 0)
      const sky = irradiance(0, up).add(irradiance(1, up))
      // 창으로 드는 빛은 푸른 천정보다 흰 지평선 쪽 하늘과 햇빛 받은 땅에서 온다. 천정의 색 그대로면 방이 파랗게 물든다
      return mix(sky, vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), 0.6)
        .mul(open.x)
        .mul(skyLevel)
        .div(Math.PI)
    }
    if (dir === normalWorld) {
      const below = normalWorld.y.mul(-0.5).add(0.5).toVar()
      const hidden = open.y.oneMinus().max(0).toVar()
      // 볕 든 땅에서 올라오는 빛과, 해를 마주 본 벽에서 옆으로 되비친 빛. 늦은 오후의 그늘이 형광등을 켠 듯 푸르지 않고 따뜻한 까닭이다
      const sun = vec3(world.sunLight).mul(world.sunUp).mul(sunnyAround(besideWall).mul(0.85).add(0.15)).toVar()
      const ground = sun
        .mul(vec3(...GROUND))
        .mul(world.sunDir.y.max(0))
        .mul(below.mul(0.92).add(0.08))
      // 그늘진 면은 해를 등지므로 맞은편의 볕 든 벽과 나무를 본다. 둘레가 막힌 곳일수록 그런 벽이 많다
      const facing = normalWorld.dot(vec3(world.sunDir)).mul(-0.42).add(0.58)
      const across = sun
        .mul(vec3(...WALL))
        .mul(world.sunDir.y.mul(world.sunDir.y).oneMinus().max(0).sqrt())
        .mul(facing)
        .mul(open.x.oneMinus().max(0).mul(0.75).add(0.25))
        .mul(ACROSS)
      const dim = vec3(floorLight)
        .mul(Math.PI)
        .mul(below.mul(open.y.mul(0.5).add(0.5)).add(hidden.mul(WALLS)))
      const sky = irradiance(0, normalWorld).mul(open.x).add(irradiance(1, normalWorld).mul(open.y)).toVar()
      // 하늘이 가려진 숲 속과 골목일수록 여러 번 되비쳐 푸른빛이 바래고 흙과 잎의 색이 섞인다. 밤에는 푸른 채로 둔다
      const gray = hidden.mul(0.6).add(0.24).min(0.8).mul(world.night.oneMinus())
      return mix(sky, vec3(1.08, 1, 0.84).mul(dot(sky, vec3(0.2126, 0.7152, 0.0722))), gray)
        .add(dim)
        .add(ground)
        .add(across)
        .mul(skyLevel)
        .div(Math.PI)
    }
    // 반사는 한 방향만 보므로 온 방향 평균인 가림을 그대로 곱하면 바다를 마주 본 유리까지 어두워진다. 반만 건다
    const seen = mix(open.x, open.y, smoothstep(0.12, 0.5, dir.y))
    if (this.indoor) return pmremTexture(this.map, dir, getTextureLevel(this)).mul(seen.min(1)).mul(skyLevel)
    const level = getTextureLevel(this)
    const sky = pmremTexture(this.map, dir, level).mul(skyLevel)
    if (!this.around) return sky.mul(mix(seen, float(1), 0.5))
    return Fn(() => {
      // 거친 포장은 스쳐 볼수록 낮은 하늘을 비추는데, 길에서는 그쪽이 건물과 나무에 막혀 있다. 반만 가리면 그늘진 길이 푸르게 뜬다
      const out = vec3(sky)
        .mul(mix(seen, float(1), smoothstep(0.25, 0.55, float(level)).oneMinus().mul(0.4).add(0.1)))
        .toVar()
      const clear = smoothstep(0.2, 0.42, float(level)).oneMinus().toVar()
      If(clear.greaterThan(0), () => {
        const s = surroundings(positionWorld, dir).toVar()
        out.assign(mix(out, mix(vec3(sky), s.rgb, s.a), clear))
      })
      return out
    })()
  }
}
