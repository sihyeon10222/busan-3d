import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalNodeMaterial,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu'
import { normalMap } from 'three/tsl'
import type { CampusContext } from '../../../shared/lib/feature'
import { loadBin, loadPixels, type Pixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { lampGround, nightFill } from '../../../shared/tsl/lamps'
import { attribute, float, mix, normalWorldGeometry, positionWorld, smoothstep, texture, varying, vec3, type N } from '../../../shared/tsl/tsl'
import { besideWall, maps as area, skyBands } from '../../../shared/tsl/world'
import { buildGeometry } from './building-geometry'

const sheet = (p: Pixels, srgb: boolean) => {
  const t = new DataTexture(new Uint8Array(p.pixels.buffer), p.width, p.height, RGBAFormat, UnsignedByteType)
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 16
  t.needsUpdate = true
  return dropPixels(t)
}

/**
 * 노면에 얹는 얇은 면들: 닳은 차선, 맨홀, 빗물받이, 메운 금, 기름 얼룩, 점자 블록(scripts/build_decals.py).
 * 비치는 면이라 깊이를 쓰지 않고, 땅의 삼각형에 맞춰 잘라 두어 몇 mm만 떠 있다.
 */
export const createDecals = async (ctx: CampusContext) => {
  const size = ctx.quality.smallTextures ? 1024 : 2048
  const [c, color, bend] = await Promise.all([
    loadBin('campus/decals.bin'),
    loadPixels(`campus/decal_a_${size}.webp`),
    loadPixels(`campus/decal_n_${size}.webp`),
  ])
  const geometry = buildGeometry(c, 'd')!
  geometry.getAttribute('uv').normalized = true
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'campus-decal'
  m.transparent = true
  m.depthWrite = false
  const at = attribute('uv', 'vec2')
  const own = varying(attribute('col', 'vec4'))
  const mat = varying(attribute('mat', 'uvec4').toVec4()).setInterpolation('flat') as N
  const paint = mat.x
  const a = texture(sheet(color, true), at)
  const n = texture(sheet(bend, false), at)
  const p = positionWorld.xz
  // 칠은 골재의 꼭대기부터 닳는다: 넓은 얼룩(차가 자주 밟는 자리)이 정하고 잔 알갱이가 가른다
  const broad = area.noise
    .sample(p.div(23))
    .x.mul(0.6)
    .add(area.noise.sample(p.div(7.1)).y.mul(0.4))
  const fine = area.noise
    .sample(p.mul(1.7))
    .z.mul(0.55)
    .add(area.noise.sample(p.mul(0.55)).x.mul(0.45))
  const left = smoothstep(0.26, 0.5, fine.add(broad.sub(0.5).mul(1.1)).add(0.06))
  const tint = own.rgb.mul(own.rgb)
  const dirty = mix(vec3(0.6, 0.57, 0.5), vec3(1), broad.smoothstep(0.35, 0.7))
  const albedo = mix(a.rgb.mul(tint), tint.mul(dirty), paint).toVar('decalColor')
  m.colorNode = albedo
  m.opacityNode = mix(n.b, left.mul(0.94), paint).mul(own.a)
  m.roughnessNode = mat.y.div(255)
  m.metalnessNode = float(0)
  m.normalNode = normalMap(mix(vec3(n.rg, 1), vec3(0.5, 0.5, 1), paint))
  m.envNode = ctx.skyLight(skyBands(besideWall)) as never
  // 무늬 없는 칠은 그림 자리가 한 점이라 normalMap이 법선을 정하지 못한다. 그대로 쓰면 밤에 차선만 가로등 빛을 못 받아 땅보다 어둡다
  const lamps = lampGround(m.roughnessNode as N, normalWorldGeometry)
  m.emissiveNode = albedo.mul(lamps.pool.add(nightFill(float(1)))).add(lamps.sheen)
  const mesh = new Mesh(geometry, m)
  mesh.name = 'campus-decals'
  mesh.receiveShadow = true
  // 풀과 유리보다 먼저
  mesh.renderOrder = 1
  return mesh
}
