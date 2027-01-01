import type { Object3D, PerspectiveCamera, Scene, Vector3, WebGPURenderer } from 'three/webgpu'
import type { Container } from './container'

export type TileLod = 'a' | 'c' | 'd'

/** 기능들이 함께 쓰는 도시. 기능은 서로를 모르고 이 문맥만 안다. */
export interface CityContext {
  renderer: WebGPURenderer
  scene: Scene
  camera: PerspectiveCamera
  params: URLSearchParams
  /** 지면 높이(m). 8m 격자를 보간한 값이라 계단과 옹벽에서는 1m쯤 틀릴 수 있다 */
  groundAt(x: number, z: number): number
  /** 타일이 켜질 때(이미 켜진 것 포함)와 꺼질 때 부른다. root에 붙인 물체는 타일과 함께 사라진다 */
  onTile(show: (id: string, lod: TileLod, data: Container, root: Object3D) => void, gone?: (id: string, lod: TileLod) => void): void
  /**
   * 여러 타일을 folder의 판으로 한 프레임에 바꾸고 그 프레임에 then을 부른다. null이면 일반판으로 되돌린다.
   * seen이면 바뀌는 것이 눈앞이다. 다 받기 전에 먼저 내려선 거리라면 안개로 덮은 사이에 바꾼다
   */
  setTileVariant(ids: string[], folder: string | null, then: () => void, seen?: boolean): Promise<void>
  /** 곧 setTileVariant로 바꿀 판의 파일을 미리 받아 압축된 채로 쥔다. 받지 못해도 실패하지 않는다(바꿀 때 다시 받는다) */
  primeTileVariant(ids: string[], folder: string): Promise<void>
  /** 물건을 두지 않을 자리. 원본 화각과 장소 목록의 카메라가 물체 속에 놓이지 않게 한다 */
  clearings: Clearing[]
  /** 나무만 비울 자리(산책로). 화각의 빈터와 달리 다른 물건은 그대로 둔다 */
  walks: Clearing[]
  /** 함께 켜진 기능인지. 같은 물체를 두 기능이 그리지 않게 서로 비켜 줄 때 쓴다 */
  has(feature: string): boolean
  /** 지금 시간대. 0 = 낮, 1 = 밤 */
  night(): number
  /** 자동 비행 중인지. 무거운 것을 새로 받거나 켜는 일을 미룰 때 쓴다 */
  touring(): boolean
  /** 곧 갈 자리. 장소로 옮겨 가는 동안에는 도착할 곳, 그 밖에는 카메라 자리다 */
  heading(): Vector3
  /** 품질 배율(0.5~1.5). 거리와 개수에 곱한다 */
  quality: { distance: number }
}

/** 카메라가 서는 자리. 앞쪽으로 reach만큼 뻗은 부채꼴이 비어 있어야 한다 */
export interface Clearing {
  x: number
  y: number
  z: number
  /** 보는 방향(수평 단위 벡터) */
  dx: number
  dz: number
  /** 둘레의 반지름과 앞쪽으로 비우는 거리(m) */
  radius: number
  reach: number
  /** 이 이름의 구역이 화면에 있는 동안에만 비우면 되는 자리. 없으면 늘 비운다 */
  zone?: string
  /** 가로수도 비켜야 하는 자리. 구역의 화각은 가로수까지 보고 맞춘 것이라 달지 않는다 */
  trees?: boolean
}

/** 구역이 화면에 나와 있는지. 구역 기능은 도시 타일을 바꿔 끼우는 바로 그 프레임에 묶음의 visible을 바꾼다 */
export const zoneShown = (scene: Object3D, zone: string) => scene.children.some((c) => c.visible && c.name === `zone-${zone}`)

/** (x, z)에 놓일 반지름 r의 물체가 빈터를 침범하는지. y는 물체 밑동의 높이, height는 물체의 키 */
export const blocksClearing = (list: Clearing[], x: number, z: number, r: number, y = -Infinity, height = Infinity) =>
  list.some((c) => {
    const ex = x - c.x
    const ez = z - c.z
    const along = Math.max(0, Math.min(c.reach, ex * c.dx + ez * c.dz))
    const width = c.radius + along * 0.3
    const top = height === Infinity ? Infinity : y + height
    return y < c.y + 2 && top > c.y - 2 - along * 0.35 && Math.hypot(ex - along * c.dx, ez - along * c.dz) < width + r
  })

export interface Feature {
  name: string
  update?(dt: number, now: number): void
  /** 자료를 더 받는 중이면 true */
  busy?(): boolean
  /** 도착할 자리(ctx.heading)에서 보일 것을 아직 받는 중이면 true. 이동이 하늘에서 조금 기다린다 */
  awaited?(): boolean
  /** 걷는 동안의 충돌. 실제로 설 자리를 돌려준다(x, z만 쓴다) */
  walk?(from: Vector3, to: Vector3): Vector3
  /** 정밀한 바닥 높이. 구역 밖이면 null */
  groundAt?(x: number, z: number): number | null
}

export type CreateFeature = (ctx: CityContext) => Promise<Feature>
