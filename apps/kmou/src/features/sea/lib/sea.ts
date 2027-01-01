import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RGBAFormat,
  RedFormat,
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
import { loadJson, loadPixels, type Pixels } from '../../../shared/lib/loader'
import { Mirror } from './mirror'
import { createSeaGeometry } from './sea-geometry'
import { createSeaMaterial, createSeaUniforms, seaLevelAt, steadyViewProjection, type SeaUniforms } from './sea-material'
import type { WaveTile } from './wave-bake'
import { WaveField } from './wave-field'

const image = (px: Pixels, srgb = false) => {
  const t = new DataTexture(new Uint8Array(px.pixels.buffer), px.width, px.height, RGBAFormat, UnsignedByteType)
  if (srgb) t.colorSpace = SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return dropPixels(t)
}

/** 회색 그림 한 장을 채널 하나로 올린다. 1m 칸의 물가 그림을 RGBA로 두면 GPU 메모리가 네 배(90MB)가 된다 */
const gray = (px: Pixels) => {
  const n = px.width * px.height
  const data = new Uint8Array(n)
  for (let i = 0; i < n; i++) data[i] = px.pixels[i * 4]
  const t = new DataTexture(data, px.width, px.height, RedFormat, UnsignedByteType)
  // 채널이 하나면 줄의 바이트 수가 4의 배수라는 보장이 없다
  t.unpackAlignment = 1
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return dropPixels(t)
}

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

/** 바다 한 장을 만들어 장면에 붙인다. 물결과 반사는 바다가 그려지기 직전에 그 프레임의 카메라로 갱신된다. small이면 물가 그림을 2m 칸으로 받는다. mirror = 화면에 대한 반사 그림의 배율 */
export const createSea = async (scene: Scene, small: boolean, mirrorScale: number) => {
  const [ctrl, sat, shore, bin] = await Promise.all([
    loadPixels('global/sea_ctrl.webp'),
    loadPixels('global/sea_sat.webp'),
    loadPixels(small ? 'sea/shore_s.webp' : 'sea/shore.webp'),
    loadJson<{ tiles: WaveTile[] }>('sea/waves.json'),
  ])
  const uniforms = createSeaUniforms()
  const waves = new WaveField(bin.tiles)
  const mirror = new Mirror()
  mirror.scale = mirrorScale
  const material = createSeaMaterial(waves, mirror, { ctrl: image(ctrl), sat: image(sat, true), shore: gray(shore), environment: skyMap(scene) }, uniforms)
  const fine = createSeaGeometry(true)
  const coarse = createSeaGeometry(false)
  const mesh = new Mesh(coarse, material)
  mesh.name = 'sea'
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  mesh.userData = { uniforms, waves, mirror, fine, coarse, fresh: true }
  const size = new Vector2()
  const ahead = new Vector3()
  let first = true
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    // 깊이를 먼저 그리는 화질에서는 한 프레임에 두 번 불린다. 물결과 반사는 프레임마다 한 번이면 된다
    if (!mesh.userData.fresh) return
    mesh.userData.fresh = false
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
  sea.userData.fresh = true
  sea.geometry = eye.y < (sea.geometry === fine ? 46 : 42) ? fine : coarse
}
