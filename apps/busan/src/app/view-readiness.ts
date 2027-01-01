import { Box3, Frustum, Matrix4, Vector3, PerspectiveCamera, type Quaternion } from 'three/webgpu'

/** 고개를 돌리면 곧 보일 타일을 고를 때 화면의 양옆과 위아래로 더 보는 각도(도) */
const MARGIN = 28
/** 화면 가장자리로 치는 각도(도). 몇 프레임에 한 번 살피는 사이에 빠르게 돌려도 넘지 않을 만큼 */
const EDGE = 8

/** 세로로 긴 화면에서 세로 시야각의 상한(도). 가로를 지키면 휴대폰에서 100도를 넘어 휘어 보인다 */
export const MAX_VFOV = 74

/** 가로 시야각(도)과 화면 비율에서 세로 시야각(도) */
export const verticalFov = (hfov: number, aspect: number) => (2 * Math.atan(Math.tan((hfov * Math.PI) / 360) / aspect) * 180) / Math.PI

/** 화각을 사방으로 margin도 넓힌 카메라. 한 변이 170도를 넘지 않는다 */
export const widened = (camera: PerspectiveCamera, margin: number) => {
  const wide = (half: number) => Math.tan(Math.min((85 * Math.PI) / 180, half + (margin * Math.PI) / 180))
  const v = (camera.fov * Math.PI) / 360
  const tall = wide(v)
  const across = wide(Math.atan(Math.tan(v) * camera.aspect))
  // 깊이의 방향과 좌표계까지 따라와야 절두체의 면이 맞는다
  const c = new PerspectiveCamera().copy(camera, false)
  c.fov = (Math.atan(tall) * 360) / Math.PI
  c.aspect = across / tall
  c.updateProjectionMatrix()
  return c
}

/** 옮겨 가는 길의 한 자리. at = 지금부터의 시간(초) */
export interface Waypoint {
  at: number
  position: Vector3
  quaternion: Quaternion
  /** 가로 시야각(도) */
  hfov: number
}

const frustumOf = (c: PerspectiveCamera) =>
  new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth)

/** 화면에 드는 타일을 세고, 그 가운데 몇이 켜졌는지 알려 준다. 첫 화면을 언제 보일지 정하는 데 쓴다. */
export const createViewReadiness = (tiles: Record<string, { lods: string }>, listen: (show: (id: string) => void) => void) => {
  const shown = new Set<string>()
  listen((id) => shown.add(id))
  const boxes = Object.entries(tiles)
    .filter(([, t]) => t.lods)
    .map(([id]) => {
      const x = (Number(id.slice(1, 3)) - 9) * 1000
      const z = (9 - Number(id.slice(5, 7))) * 1000
      return { id, box: new Box3(new Vector3(x, 0, z - 1000), new Vector3(x + 1000, 300, z)) }
    })
  let visible = new Set<string>()
  let edge = new Set<string>()
  let soon = new Set<string>()
  const scout = new PerspectiveCamera()
  const within = (f: Frustum) => new Set(boxes.filter((b) => f.intersectsBox(b.box)).map((b) => b.id))
  return {
    /** 카메라를 옮긴 뒤 부른다. */
    look(camera: PerspectiveCamera) {
      camera.updateMatrixWorld()
      visible = within(frustumOf(camera))
      edge = within(frustumOf(widened(camera, EDGE)))
      soon = within(frustumOf(widened(camera, MARGIN)))
    },
    /** 화면에 드는 타일인지. 스트리머가 먼저 받을 것을 고를 때 쓴다 */
    has: (id: string) => visible.has(id),
    edge: (id: string) => edge.has(id),
    /** 고개를 조금 돌리면 화면에 들 타일인지. 메모리를 아끼는 기기는 이 밖의 타일을 쥐지 않는다 */
    soon: (id: string) => soon.has(id),
    /** 길을 따라가며 볼 타일마다, 처음 보기까지 남은 시간(초). like = 지금 카메라(화면의 비율과 깊이의 방향을 빌린다) */
    along(like: PerspectiveCamera, way: Waypoint[]) {
      const first = new Map<string, number>()
      scout.copy(like, false)
      for (const w of way) {
        scout.position.copy(w.position)
        scout.quaternion.copy(w.quaternion)
        scout.fov = Math.min(MAX_VFOV, verticalFov(w.hfov, like.aspect))
        scout.updateProjectionMatrix()
        scout.updateMatrixWorld(true)
        for (const id of within(frustumOf(widened(scout, EDGE)))) if (!first.has(id)) first.set(id, w.at)
      }
      return first
    },
    count: () => ({ done: [...visible].filter((id) => shown.has(id)).length, total: visible.size }),
  }
}
