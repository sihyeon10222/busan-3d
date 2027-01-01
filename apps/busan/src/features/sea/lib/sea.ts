import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  Vector3,
  type BufferGeometry,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { device } from '../../../shared/lib/device'
import { loadJson, loadPixels, type Pixels } from '../../../shared/lib/loader'
import { BridgeLights, type BridgeFile } from './bridge-lights'
import { Mirror } from './mirror'
import { createSeaGeometry } from './sea-geometry'
import { createSeaMaterial, createSeaUniforms, seaLevelAt, steadyViewProjection, type SeaUniforms } from './sea-material'
import type { WaveTile } from './wave-bake'
import { WaveField } from './wave-field'

const sampled = <T extends DataTexture | DataArrayTexture>(t: T): T => {
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  dropPixels(t)
  return t
}

const image = (px: Pixels, srgb = false) => {
  const t = new DataTexture(new Uint8Array(px.pixels.buffer), px.width, px.height, RGBAFormat, UnsignedByteType)
  if (srgb) t.colorSpace = SRGBColorSpace
  return sampled(t)
}

/** 크기가 같은 그림을 배열 한 장으로 쌓는다. */
const stack = (all: Pixels[]) => {
  const { width, height } = all[0]
  const data = new Uint8Array(width * height * 4 * all.length)
  all.forEach((px, i) => {
    if (px.width !== width || px.height !== height) throw new Error('바다의 두 그림은 크기가 같아야 합니다(device-tier.ts의 PHONE_IMAGES)')
    data.set(new Uint8Array(px.pixels.buffer), i * width * height * 4)
  })
  const t = new DataArrayTexture(data, width, height, all.length)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  return sampled(t)
}

/** 물가의 불빛 그림은 색과 거리를 위아래로 이어 두었다. 거리를 알파에 싣는다. 자료가 없으면 비친 불빛 없이 둔다 */
const shoreLights = (px: Pixels | null) => {
  if (!px) return image({ pixels: new Uint8ClampedArray(4), width: 1, height: 1 } as Pixels)
  const height = px.height / 2
  const n = px.width * height * 4
  const out = px.pixels.slice(0, n)
  for (let i = 0; i < n; i += 4) out[i + 3] = px.pixels[n + i]
  return image({ ...px, pixels: out, height })
}

/**
 * 다리 그늘(한 채널)을 다른 그림의 남는 알파에 싣는다. 화소 셰이더가 읽는 그림 수를 늘리지 않으려는 것이다.
 * 크기가 다른 그림에는 그 화소가 덮는 네모의 평균을 싣는다.
 */
const withAlpha = (px: Pixels, from: Pixels | null, channel: number): Pixels => {
  if (!from) return px
  const fx = from.width / px.width
  const fy = from.height / px.height
  for (let y = 0; y < px.height; y++) {
    const y0 = Math.floor(y * fy)
    const y1 = Math.max(y0 + 1, Math.round((y + 1) * fy))
    for (let x = 0; x < px.width; x++) {
      const x0 = Math.floor(x * fx)
      const x1 = Math.max(x0 + 1, Math.round((x + 1) * fx))
      let sum = 0
      for (let b = y0; b < y1; b++) for (let a = x0; a < x1; a++) sum += from.pixels[(b * from.width + a) * 4 + channel]
      px.pixels[(y * px.width + x) * 4 + 3] = 255 - Math.round(sum / ((x1 - x0) * (y1 - y0)))
    }
  }
  return px
}

/** 물에 비친 다리의 불빛의 세기(장면 단위). 실행 중에는 sea의 userData.bridges.strength로 바꾼다(0이면 끔) */
const BRIDGE_LEVEL = 0.01

/** 이 구역이 켜지면 광안리 모래가 정밀 모래로 바뀌어 물가가 옮겨 간다 */
const SAND_ZONE = 'zone-gwangalli'

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** look 기능이 만든 하늘 환경맵(PMREM). 하늘빛 노드가 들고 있는 그림을 꺼내 쓴다. */
const skyMap = (scene: Scene) => {
  const t = scene.environment ?? (scene.environmentNode as unknown as { map?: Texture } | null)?.map
  if (!t) throw new Error('하늘 환경맵이 아직 없습니다')
  return t as Texture
}

/** 바다가 쓰는 그림. app이 하늘을 만드는 동안 미리 부른다 */
export const SEA_IMAGES = ['global/sea_ctrl.webp', 'global/sea_sat.webp', 'sea/shore.webp', 'sea/shadow.webp', 'sea/lights.webp']

/** 바다 한 장을 만들어 장면에 붙인다. 물결과 반사는 바다가 그려지기 직전에 그 프레임의 카메라로 갱신된다. */
export const createSea = async (scene: Scene) => {
  const [ctrl, sat, shore, shadow, lights, bridge, bin] = await Promise.all([
    loadPixels('global/sea_ctrl.webp'),
    loadPixels('global/sea_sat.webp'),
    loadPixels('sea/shore.webp'),
    loadPixels('sea/shadow.webp').catch(() => null),
    loadPixels('sea/lights.webp').catch(() => null),
    device.tier === 0 ? loadJson<BridgeFile>('sea/bridges.json').catch(() => null) : null,
    loadJson<{ tiles: WaveTile[] }>('sea/waves.json'),
  ])
  const uniforms = createSeaUniforms()
  const waves = new WaveField(bin.tiles, device.sea.waves)
  const mirror = new Mirror()
  mirror.scale = device.sea.mirror
  mirror.enabled = device.sea.mirror > 0
  // 화소마다 선분 서른 개를 셈하므로 가장 높은 단계에서만 조립한다
  const bridges = bridge ? new BridgeLights() : null
  if (bridge) bridges?.fill(bridge, BRIDGE_LEVEL)
  const material = createSeaMaterial(
    waves,
    mirror,
    // 다리 그늘: R 늦은 오후, G 한낮, B 오후(bake_waves.py shadow). 기본 시간대인 오후와 그늘이 긴 늦은 오후를 8m 칸에 싣는다
    {
      coast: stack([withAlpha(ctrl, shadow, 2), withAlpha(shore, shadow, 0)]),
      sat: image(withAlpha(sat, shadow, 1), true),
      lights: shoreLights(lights),
      environment: skyMap(scene),
    },
    uniforms,
    { glint: device.sea.glint, bridges },
  )
  const fine = createSeaGeometry(true)
  const coarse = createSeaGeometry(false)
  const mesh = new Mesh(coarse, material)
  mesh.name = 'sea'
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  mesh.userData = { uniforms, waves, mirror, fine, coarse, bridges }
  const size = new Vector2()
  const ahead = new Vector3()
  let first = true
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    const gl = renderer as unknown as WebGPURenderer
    const cam = camera as PerspectiveCamera
    const e = cam.position
    cam.getWorldDirection(ahead)
    // 똑바로 내려다볼 때는 화면 위쪽을 앞으로 삼는다
    if (Math.hypot(ahead.x, ahead.z) < 0.2) ahead.set(0, 1, 0).applyQuaternion(cam.quaternion)
    const l = Math.hypot(ahead.x, ahead.z) || 1
    const height = Math.max(0.3, e.y - seaLevelAt(e.x, e.z))
    uniforms.eye.value.set(e.x, e.z)
    uniforms.yaw.value.set(ahead.x / l, -ahead.z / l)
    uniforms.spread.value = Math.max(1, Math.min(60, height / 5))
    uniforms.relief.value = 1 - smooth(14, 40, height)
    // 원본은 망원으로 내려다본 만(gwangalli_M5)도 눈높이 물로 그렸다. 좁은 화각은 높이와 상관없이 눈높이 물빛을 쓴다
    const tele = 1 - smooth(20, 30, (Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) * 360) / Math.PI)
    uniforms.tele.value = tele * smooth(30, 90, height)
    uniforms.eyeLevel.value = Math.max(tele, 1 - smooth(80, 190, height))
    uniforms.eyeColor.value = Math.max(tele, 1 - smooth(18, 60, height))
    gl.getDrawingBufferSize(size)
    uniforms.pixel.value = (cam.fov * Math.PI) / 180 / size.y
    uniforms.heroSand.value = scene.children.some((c) => c.name === SAND_ZONE && c.visible) ? 1 : 0
    if (!first) uniforms.previousViewProjection.value.copy(uniforms.viewProjection.value)
    steadyViewProjection(cam, uniforms.viewProjection.value)
    if (first) uniforms.previousViewProjection.value.copy(uniforms.viewProjection.value)
    first = false
    waves.update(uniforms.t.value)
    mirror.render(gl, scene, cam, seaLevelAt(e.x, e.z), size.x, size.y)
  }
  scene.add(mesh)
  return mesh
}

/** 물결의 시간을 흘리고 카메라 높이에 맞는 판을 고른다. 판의 자리는 셰이더가 카메라에 맞춘다. */
export const updateSea = (sea: Mesh, eye: Vector3, dt: number) => {
  const { uniforms, fine, coarse } = sea.userData as { uniforms: SeaUniforms; fine: BufferGeometry; coarse: BufferGeometry }
  uniforms.t.value += dt
  sea.geometry = eye.y < (sea.geometry === fine ? 46 : 42) ? fine : coarse
}
