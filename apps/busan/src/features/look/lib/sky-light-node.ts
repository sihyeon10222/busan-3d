import { Color, Node, Vector3, type NodeBuilder, type Texture } from 'three/webgpu'
import { float, max, mix, normalWorld, pmremTexture, smoothstep, uniform, uniformArray, vec3, type N } from '../../../shared/tsl/tsl'
import { besideWall, interreflect, shadeFill, skyBands, sunBounce } from '../../../shared/tsl/world'

const BANDS = 2
/** 하늘을 고도 20도에서 둘로 나눈 띠마다의 구면조화 9계수(복사조도용). */
const coefficients = uniformArray(Array.from({ length: 9 * BANDS }, () => new Vector3()))
/** 땅이 되비추는 하늘빛의 휘도 */
export const floorLight = uniform(new Color(0.03, 0.03, 0.03))
/** 볕 받는 땅과 벽이 되비추는 햇빛: 해의 복사조도 x 반사율. 자리마다의 몫(sunBounce)을 곱해 쓴다. 0이면 끈다 */
export const bounceLight = uniform(new Color(0, 0, 0))

/** 시간대가 섞이는 동안, 마지막으로 구운 하늘에 곱하는 밝기. 다 섞이면 1 */
export const skyLevel = uniform(1)

/** 위를 보는 면(그늘진 길바닥)이 둘레의 볕 든 벽에서 받는 몫. 옆과 아래를 보는 면이 1이다 */
export const FLOOR_FROM_WALLS = 0.9

/** 하늘을 가린 만큼 볕 든 벽이 보인다. 트인 지붕과 마당에는 되비친 햇빛이 덜 닿고 깊은 골목에서 가장 크다 */
export const wallShare = (open: N): N => mix(float(1.2), float(0.6), open)

/** 거친 면의 반사에 곱하는 색. 거친 반사는 확산과 다름없는데 보이는 하늘은 채도를 올려 구운 것이라, 확산용 하늘의 색으로 되돌린다 */
const ROUGH_TINT = vec3(1.3, 1, 0.78)

/** 띠의 경계. scripts/web/bake_global.py의 shade()와 같은 값이어야 한다. */
const CUT = (20 * Math.PI) / 180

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

  /** 되비친 햇빛. 구역의 재질(zone-light.ts)이 도시와 같은 값을 읽는다 */
  readonly bounce = bounceLight

  /**
   * map = 반사에 비치는 하늘(눈에 보이는 하늘), fill = 확산용 하늘(조명용 하늘 x 채움빛 색).
   * 구역의 재질(zone-light.ts)도 이 둘을 읽는다: 반사는 map, 둘레 하늘의 평균색은 fill.
   */
  constructor(
    readonly map: Texture,
    readonly fill: Texture,
  ) {
    super('vec3')
  }

  override setup(builder: NodeBuilder) {
    const { getUV, getTextureLevel } = (builder as unknown as { context: { getUV(n: unknown, b: unknown): N; getTextureLevel(n: unknown): N } }).context
    const dir = getUV(this, builder)
    const open = skyBands(besideWall)
    if (dir === normalWorld) {
      const down = normalWorld.y.mul(-0.5).add(0.5)
      // 되비친 햇빛은 아래와 옆에서 온다. 위를 보는 면(그늘진 길바닥)도 둘레의 볕 받는 벽에서 조금 받는다
      const fromSun = vec3(bounceLight)
        .mul(sunBounce(besideWall))
        .mul(mix(mix(float(0.6), float(FLOOR_FROM_WALLS), shadeFill), float(1), down))
        .mul(mix(float(1), wallShare(open.y), shadeFill))
      const bounce = vec3(floorLight).mul(Math.PI).mul(down).mul(open.y.mul(0.5).add(0.5)).add(fromSun)
      return irradiance(0, normalWorld).mul(open.x).add(irradiance(1, normalWorld).mul(open.y)).add(bounce).mul(interreflect(open.y)).mul(skyLevel).div(Math.PI)
    }
    // 반사는 한 방향만 보므로 온 방향 평균인 가림을 그대로 곱하면 바다를 마주 본 유리까지 어두워진다. 반만 건다.
    // 거친 면(아스팔트, 벽)은 넓게 모아 비추므로 확산처럼 다 가린다. 반만 가리면 깊은 골목의 길바닥에 보이지도 않는 하늘이 비쳐 남색이 된다
    const level = getTextureLevel(this).toVar()
    const rough = smoothstep(0.35, 0.75, level).mul(shadeFill).toVar()
    const seen = mix(open.x, open.y, smoothstep(0.12, 0.5, dir.y))
    return pmremTexture(this.map, dir, level)
      .mul(mix(seen, float(1), rough.oneMinus().mul(0.5)))
      .mul(mix(vec3(1), interreflect(open.y).mul(ROUGH_TINT), rough))
      .mul(skyLevel)
  }
}
