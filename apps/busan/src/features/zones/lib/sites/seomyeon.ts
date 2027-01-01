import { DataTexture, LinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType, type MeshPhysicalNodeMaterial } from 'three/webgpu'
import { loadPixels } from '../../../../shared/lib/loader'
import {
  asin,
  atan,
  cameraPosition,
  float,
  mix,
  normalWorld,
  positionWorld,
  reflect,
  smoothstep,
  texture,
  vec2,
  vec3,
  type N,
} from '../../../../shared/tsl/tsl'
import { world } from '../../../../shared/tsl/world'
import type { Maker } from '../materials'
import { createPlainMaterial } from '../plain-material'
import type { SiteModule } from '../sites'
import { zoneAttributes } from '../vertex'

/** 둘레 그림을 찍을 때의 노출(scripts/web/zone_mirror.mjs가 적어 준 값) */
const SHOT_EXPOSURE = 14.4

/** 특화거리 조형물의 거울 공이 비추는 거리. 하늘만 비추면 흰 플라스틱 공처럼 보인다. */
const mirrorMap = () => {
  const t = new DataTexture(new Uint8Array([90, 96, 104, 255]), 1, 1, RGBAFormat, UnsignedByteType)
  t.colorSpace = SRGBColorSpace
  t.wrapS = RepeatWrapping
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  void loadPixels('zones/seomyeon/mirror.webp').then((p) => {
    t.dispose()
    t.image = { data: new Uint8Array(p.pixels), width: p.width, height: p.height }
    t.needsUpdate = true
  })
  return t
}

const gloss: Maker = ({ surfaces, light }) => {
  const m = createPlainMaterial(surfaces, light, true) as MeshPhysicalNodeMaterial
  const map = light.own(mirrorMap())
  const chrome = smoothstep(0.8, 0.95, zoneAttributes().par.y)
  const r = reflect(positionWorld.sub(cameraPosition).normalize(), normalWorld)
  // 위도·경도 그림: 가로는 동쪽에서 북쪽으로 도는 각, 세로는 위에서 아래
  const c = texture(map, vec2(atan(r.z.negate(), r.x).div(Math.PI * 2), float(0.5).sub(asin(r.y.clamp(-1, 1)).div(Math.PI)))).level(0).rgb
  // 톤 곡선을 거친 화면 색을 밝은 곳만 늘려 장면의 밝기로 되돌린다
  const street = c.div(float(1.04).sub(c.mul(0.9))).div(SHOT_EXPOSURE)
  // 그림은 17:30의 것이라 밤에는 노출에 맞춰 어둡게만 비춘다
  const night = float(SHOT_EXPOSURE * 0.28).div(world.exposure)
  const seen = street.mul(vec3(0.84, 0.85, 0.86)).mul(mix(world.daylight.min(1.6), night, world.night))
  m.emissiveNode = mix(m.emissiveNode as unknown as N, seen, chrome)
  m.specularIntensityNode = chrome.oneMinus()
  const base = m.colorNode as unknown as N
  m.colorNode = vec3(base).mul(chrome.oneMinus())
  return m
}

/** 서면 구역에만 있는 것. 쓸 수 있는 갈고리는 docs/web/zones.md. */
export const site: SiteModule = { materials: { gloss } }
