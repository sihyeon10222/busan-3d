import { MathUtils, Vector3, type PerspectiveCamera } from 'three/webgpu'

/** 물결이 화면 옆의 물체를 비출 수 있도록 가로 화각을 이만큼 넓혀 그린다 */
const WIDEN = 1.22
/** 물결이 면을 세워 비추는 몫: 잔잔한 물이 비출 높이각보다 이만큼(rad) 위까지 그린다. 모자라면 그림 가장자리의 벽이 물 전체로 늘어난다 */
const ABOVE = 0.34
const BELOW = 0.05

/**
 * 물에 비칠 것을 그릴 카메라 c를 수면(level) 아래에 놓는다. 반환: 세로 화각(rad).
 * 화면을 그대로 뒤집은 화각으로는 모자란다. 물결은 화면에 비칠 자리보다 훨씬 높은 곳(하늘)을 비추므로,
 * 방위만 맞추고 화면의 물이 비출 높이각 전체를 담는 카메라를 새로 만든다. 화면 안정화용 흔들림도 들어가지 않는다.
 */
export const placeMirrorCamera = (c: PerspectiveCamera, camera: PerspectiveCamera, level: number) => {
  const h = camera.position.y - level
  const e = camera.matrixWorld.elements
  const forward = new Vector3(-e[8], -e[9], -e[10])
  const down = -Math.asin(MathUtils.clamp(forward.y, -1, 1))
  const half = (camera.fov * Math.PI) / 360
  const lowest = Math.max(-BELOW, down - half - BELOW)
  const highest = Math.min(1.5, Math.max(down + half, 0) + ABOVE)
  const tilt = (lowest + highest) / 2
  const across = (Math.tan(half) * camera.aspect * WIDEN) / Math.cos(Math.min(tilt, 0.8))
  c.fov = ((highest - lowest) * 180) / Math.PI
  c.aspect = Math.min(across, 4) / Math.tan((highest - lowest) / 2)
  c.near = Math.max(0.4, h * 0.3)
  c.updateProjectionMatrix()
  // 똑바로 내려다볼 때는 화면 위쪽이 앞이다
  if (Math.hypot(forward.x, forward.z) < 0.05) forward.set(e[4], 0, e[6])
  const flat = new Vector3(forward.x, 0, forward.z).normalize()
  const back = flat.clone().multiplyScalar(-Math.cos(tilt)).setY(-Math.sin(tilt))
  const right = new Vector3(-flat.z, 0, flat.x)
  const up = new Vector3().crossVectors(back, right)
  c.matrixAutoUpdate = false
  c.matrix.makeBasis(right, up, back).setPosition(camera.position.x, 2 * level - camera.position.y, camera.position.z)
  c.matrix.decompose(c.position, c.quaternion, c.scale)
  c.matrixWorld.copy(c.matrix)
  c.matrixWorldInverse.copy(c.matrixWorld).invert()
  if (c.reversedDepth) clipAtWater(c, h - 0.05)
  return highest - lowest
}

/**
 * 뒤집힌 카메라는 벼랑 위에 서면 땅속에 놓인다. 수면 아래로 잠긴 바위 밑동이 앞을 막아 먼바다에 네모난 얼룩을 만들므로,
 * 가까운 절단면을 수면(카메라에서 h 위)으로 바꿔 물 위에 있는 것만 그린다. 뒤집힌 깊이에서는 z = w - k x (수면에서 잰 높이)가 된다.
 * k는 화각 안의 가장 가파른 시선에서도 z가 0 밑으로 내려가지 않는 가장 큰 값이다.
 */
export const clipAtWater = (c: PerspectiveCamera, h: number) => {
  const p = c.projectionMatrix.elements
  const v = c.matrixWorldInverse.elements
  const n = [v[4], v[5], v[6]]
  const k = 1 / Math.max(0.05, Math.abs(n[0]) / p[0] + Math.abs(n[1]) / p[5] - n[2])
  p[2] = -k * n[0]
  p[6] = -k * n[1]
  p[10] = -1 - k * n[2]
  p[14] = k * h
}
