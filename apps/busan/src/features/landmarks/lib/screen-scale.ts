import { Vector2, Vector3, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu'
import { uniform } from '../../../shared/tsl/tsl'

/**
 * 화면 한 화소가 1m 앞에서 차지하는 폭(m)과 보는 눈의 자리.
 * cameraPosition을 쓰면 그림자를 그릴 때 해의 자리로 바뀌어 얇은 부재의 굵기가 달라지므로 따로 둔다.
 */
export const screenScale = { pixel: uniform(0.001), eye: uniform(new Vector3()) }

const size = new Vector2()

export const updateScreenScale = (renderer: WebGPURenderer, camera: PerspectiveCamera) => {
  renderer.getDrawingBufferSize(size)
  screenScale.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, size.y)
  camera.getWorldPosition(screenScale.eye.value)
}
