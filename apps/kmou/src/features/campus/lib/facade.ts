import {
  CustomBlending,
  MeshBasicNodeMaterial,
  NoColorSpace,
  SrcColorFactor,
  ZeroFactor,
  Vector4,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu'
import type { Pixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { hash3 } from '../../../shared/tsl/math'
import {
  attribute,
  cameraPosition,
  float,
  floor,
  fract,
  max,
  mix,
  normalWorld,
  positionWorld,
  select,
  smoothstep,
  step,
  texture,
  uint,
  uniformArray,
  uvec3,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { maps as area } from '../../../shared/tsl/world'
import type { MaterialInfo } from './materials'

/** 벽의 자리(uv1)의 1이 뜻하는 높이(m). scripts/build_buildings.py의 TALL과 같은 값 */
const TALL = 128

/** 도장한 벽(덧칠한 네모가 남는다), 판을 붙인 벽(판마다 톤이 다르다), 벽돌, 금속판, 지붕의 방수면 */
const PAINTED = ['stucco', 'stucco_white', 'paint_white', 'paint_apartment', 'concrete_smooth']
const SLABS = ['stone_panel', 'stone_light']
const METAL = ['metal_panel', 'metal_white']
const ROOFS = ['roof_gray', 'roof_green']
/** 볕에 바랜 외벽은 재질 표의 새 도장보다 어둡다. 표의 값 그대로면 한낮의 흰 벽이 화면의 흰색에 붙어 결이 사라진다 */
const FADED = 0.82

/**
 * 건물의 세월. 벽마다 밑에서의 높이와 꼭대기에서의 깊이(uv1), 나이와 건물의 씨앗(mat의 둘째, 셋째)이 실려 온다. 나이가 0이면(땅의 소품, 배) 아무것도 하지 않는다.
 * 물이 닿는 차례대로 때를 입힌다: 난간벽에서 흘러내린 줄, 땅에서 튄 흙탕, 볕이 안 드는 북쪽의 이끼, 덧칠한 자리, 판마다 다른 톤.
 * plain(낮음과 중간 단계)이면 덧칠한 자리와 판마다의 톤을 뺀다. 화면을 채운 벽에서 0.3ms가 든다.
 * 창턱과 실외기 밑의 자국은 자리를 알아야 해서 따로 붙인다(createStainMaterial).
 */
export const weatherWall = (albedo: N, mat: N, uv: N, table: MaterialInfo[], plain = false): { color: N; rough: N } => {
  const p = positionWorld
  const n = normalWorld
  const years = float(mat.y).div(255).toVar('years')
  /** 때는 처음에 빨리 앉고 뒤에는 더디다 */
  const age = years.mul(1.7).min(1).toVar('age')
  const seed = float(mat.z).div(255)
  const at = varying(attribute('uv1', 'vec2')).mul(TALL)
  // 재질의 갈래는 표에서 한 번에 읽는다. 이름마다 견주면 벽이 가득한 화면에서 비교만 열 번이 넘는다
  const has = (names: string[], t: MaterialInfo) => (names.includes(t.name) ? 1 : 0)
  const classes = uniformArray(table.map((t) => new Vector4(has(PAINTED, t), has(SLABS, t), has(METAL, t), has(ROOFS, t))))
    .element(mat.x)
    .toVar()
  const [painted, slabs, metal, roof] = [classes.x, classes.y, classes.z, classes.w]
  const wall = n.y.abs().oneMinus().saturate()
  const along = p.x.mul(0.83).add(p.z.mul(0.56)).toVar()
  const shift = seed.mul(7.3)
  // 세 번만 읽는다: 넓은 얼룩, 세로로 길게 늘인 줄, 잔 얼룩(plain이면 줄의 것을 돌려쓴다)
  const wide = area.noise.sample(vec2(along, p.y).mul(0.017).add(shift)).toVar()
  const streak = area.noise.sample(vec2(along.mul(0.21), p.y.mul(0.0075)).add(shift)).toVar()
  const small = plain ? vec3(streak.zxy) : area.noise.sample(mix(vec2(along, p.y), p.xz, n.y.abs()).mul(0.11)).toVar()
  const far = smoothstep(260, 60, p.sub(cameraPosition).length()).toVar()

  // 난간벽의 갓돌에서 떨어진 물: 줄마다 길이가 다르고 위가 짙다
  const depth = at.y.div(streak.y.mul(6.5).mul(age).add(0.5))
  const drip = smoothstep(1, 0, depth).mul(streak.x.smoothstep(0.36, 0.6)).mul(small.x.mul(0.5).add(0.6))
  // 온 벽에 옅게 남은 줄과 얼룩
  const faint = streak.z.smoothstep(0.42, 0.75).mul(0.17).add(wide.y.smoothstep(0.38, 0.72).mul(0.15)).mul(small.x.add(0.5))
  // 땅에서 튄 흙탕과, 젖었다 마른 금
  const splash = smoothstep(small.y.mul(0.75).add(0.18), 0, at.x)
  const damp = smoothstep(wide.x.mul(1.5).add(0.4), 0, at.x).mul(0.45)
  const grime = max(drip.mul(0.75), faint)
    .add(splash.mul(0.8))
    .add(damp)
    .mul(wall)
    .mul(age)
    .mul(mix(float(1), float(0.55), metal))
  // 북쪽(three의 -z)을 본 벽의 밑과 꼭대기에 이끼와 물때가 낀다
  const north = smoothstep(0.25, 0.9, n.z.negate())
  const moss = north
    .mul(smoothstep(wide.z.mul(3.4).add(0.2), 0, at.x).max(smoothstep(wide.x.mul(2.4), 0, at.y).mul(0.7)))
    .mul(small.z.smoothstep(0.3, 0.62))
    .mul(age)
    .mul(wall)
    .mul(metal.oneMinus())
  let patched: N = float(1)
  let tone: N = float(0)
  if (!plain) {
    // 도장한 벽: 크기가 제각각인 네모로 덧칠한 자국. 성긴 칸마다 하나쯤만 있다
    const uvp = uv.div(vec2(7.3, 5.1)).add(shift)
    const cell = floor(uvp)
    const h = hash3(uvec3(uint(cell.x.add(4096)), uint(cell.y.add(4096)), mat.z)).toVar()
    const local = fract(uvp).sub(h.xy.mul(0.5)).toVar()
    const span = h.zx.mul(0.35).add(0.12)
    const patchy = step(0, local.x)
      .mul(step(local.x, span.x))
      .mul(step(0, local.y))
      .mul(step(local.y, span.y))
      .mul(step(0.62, h.y))
      .mul(painted)
      .mul(wall)
      .mul(far)
      .mul(age)
    // 판을 붙인 벽: 판(0.9 x 0.45m)마다 톤이 조금씩 다르다. 그림의 되풀이도 여기서 깨진다
    const plate = floor(uv.div(vec2(0.9, 0.45)).add(1e-3))
    tone = hash3(uvec3(uint(plate.x.add(4096)), uint(plate.y.add(4096)), mat.z.add(uint(9))))
      .x.sub(0.5)
      .mul(0.055)
      .mul(slabs)
      .mul(wall)
      .mul(far)
    patched = patchy.mul(h.z.sub(0.42).mul(0.24)).add(1)
  }
  // 지붕: 방수를 덧바른 넓은 조각과 물이 고였다 마른 테
  const pond = wide.x
    .smoothstep(0.5, 0.6)
    .mul(0.2)
    .add(wide.y.smoothstep(0.5, 0.62).mul(0.22))
    .add(small.x.sub(0.5).mul(0.4))
    .add(streak.x.smoothstep(0.5, 0.7).mul(0.1))
  const roofy = roof.mul(step(0.5, n.y)).mul(age.mul(0.6).add(0.4))

  const dark = grime.mul(0.62).min(0.78)
  let c: N = albedo
    .mul(mix(float(1), float(FADED), wall))
    .mul(mix(vec3(1), vec3(0.58, 0.56, 0.52), dark.mul(1.25).min(1)))
    .mul(dark.mul(0.3).oneMinus())
  c = mix(c, c.mul(vec3(0.5, 0.62, 0.38)), moss.mul(0.85))
  c = c.mul(patched).mul(tone.add(1))
  c = c.mul(pond.mul(roofy).oneMinus())
  const on = years.greaterThan(0.001)
  return { color: select(on, c, albedo), rough: select(on, grime.mul(0.25).add(tone.mul(0.5)), float(0)) }
}

/** 얼룩의 색을 이만큼 나눠 담는다(정점 색은 0~1뿐인데 벽돌의 백화는 벽보다 밝다). scripts/kit/stains.py의 GAIN과 같은 값 */
const GAIN = 1.5

const single = (p: Pixels) => {
  const t = new DataTexture(new Uint8Array(p.pixels.buffer), p.width, p.height, RGBAFormat, UnsignedByteType)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = ClampToEdgeWrapping
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return dropPixels(t)
}

/**
 * 벽에 붙는 얼룩: 창턱의 두 귀와 실외기, 홈통 이음, 닻 구멍 밑으로 흘러내린 물과 녹. 자리와 그림의 칸(uv1), 색(col)은 만드는 도구가 정한다(scripts/kit/stains.py).
 * 벽의 색에 곱해서 섞으므로 햇빛과 그늘을 따로 셈하지 않아도 된다. reach(m) = 얼룩을 받는 거리. 받는 순간 튀지 않게 그 안에서 서서히 짙어진다.
 */
export const createStainMaterial = (atlas: Pixels, reach: number) => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-stain'
  m.transparent = true
  m.depthWrite = false
  m.fog = false
  m.blending = CustomBlending
  m.blendSrc = ZeroFactor
  m.blendDst = SrcColorFactor
  m.polygonOffset = true
  m.polygonOffsetFactor = -1
  m.polygonOffsetUnits = -2
  const col = varying(attribute('col', 'vec4'))
  const mask = texture(single(atlas), varying(attribute('uv1', 'vec2'))).r
  const show = smoothstep(reach * 0.92, reach * 0.5, positionWorld.sub(cameraPosition).length())
  m.colorNode = mix(vec3(1), col.rgb.mul(col.rgb).mul(GAIN), mask.mul(col.a).mul(show))
  m.opacityNode = float(1)
  return m
}
