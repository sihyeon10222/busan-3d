import {
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  RendererUtils,
  RenderTarget,
  Scene,
  UnsignedByteType,
  type BufferGeometry,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu'
import { groundMap } from '../../../shared/tsl/ground-map'
import { createGroundMapMaterial } from './ground-material'
import type { MaterialInfo } from './materials'

/** 앞의 그리기에서 쓰던 상태를 통째로 물려 두고 되돌리는 three의 도구. 타입 정의가 셋째 인자를 빠뜨렸다 */
const swap = RendererUtils as unknown as Record<
  'resetRendererAndSceneState' | 'restoreRendererAndSceneState',
  (renderer: WebGPURenderer, scene: Scene, state: object) => object
>

/** 그림 한 변(m)과 화소 수. 한 화소가 12.5cm다 */
const SPAN = 128
const SIZE = 1024
/** 눈이 이만큼(m) 움직일 때마다 다시 그린다. 그림의 자리를 이 간격에 맞춰 옮기므로 화소의 격자가 땅에 붙어 있다 */
const STEP = 16
/** 이보다 높이 날면 풀이 보이지 않아 그리지 않는다(m) */
const CEILING = 90

/**
 * 카메라 둘레의 땅을 위에서 내려다본 그림을 만든다. 풀 기능이 뿌리의 높이, 색, 경계를 여기서 읽는다.
 * 16m 걸을 때마다 땅의 형상을 한 번 더 그리는 것이 전부라 프레임마다 드는 값이 없다.
 */
export const createGroundMap = (renderer: WebGPURenderer, geometry: BufferGeometry, table: MaterialInfo[], groundAt: (x: number, z: number) => number) => {
  const { material, outputs } = createGroundMapMaterial(table)
  const scene = new Scene()
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  scene.add(mesh)
  const camera = new OrthographicCamera(-SPAN / 2, SPAN / 2, SPAN / 2, -SPAN / 2, 1, 400)
  camera.up.set(0, 0, -1)
  const target = new RenderTarget(SIZE, SIZE, { count: 2, minFilter: LinearFilter, magFilter: LinearFilter, type: HalfFloatType, depthBuffer: true })
  const [tone, kind] = target.textures
  tone.name = 'groundTone'
  kind.name = 'groundKind'
  kind.type = UnsignedByteType
  // 갈래는 번호라서 이웃과 섞으면 없는 갈래가 된다
  kind.minFilter = kind.magFilter = NearestFilter
  const state = {}
  let drawn = { x: Infinity, z: Infinity }
  return {
    update(eye: PerspectiveCamera['position']) {
      if (eye.y - groundAt(eye.x, eye.z) > CEILING) return
      const x = Math.round(eye.x / STEP) * STEP
      const z = Math.round(eye.z / STEP) * STEP
      if (x === drawn.x && z === drawn.z) return
      drawn = { x, z }
      const y = groundAt(x, z)
      groundMap.at.value.set(x, y, z, 1 / SPAN)
      camera.position.set(x, y + 200, z)
      camera.lookAt(x, y, z)
      camera.updateMatrixWorld()
      swap.resetRendererAndSceneState(renderer, scene, state)
      renderer.setClearColor(0x000000, 0)
      renderer.setRenderTarget(target)
      renderer.setMRT(outputs)
      renderer.render(scene, camera)
      swap.restoreRendererAndSceneState(renderer, scene, state)
      groundMap.tone.value = tone
      groundMap.kind.value = kind
    },
  }
}
