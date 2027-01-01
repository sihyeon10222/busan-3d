import type { PerspectiveCamera, Scene, Vector3, WebGPURenderer } from 'three/webgpu'

/** 걷는 사람의 눈높이(m). 걷기 조작과, 바닥 높이를 돌려주는 기능이 같은 값을 쓴다 */
export const EYE = 1.7
/** 걷는 사람의 반지름(m) */
export const BODY = 0.3

export interface Point {
  x: number
  y: number
  z: number
}
/** 디딘 바닥의 갈래. 발소리가 읽는다 */
export type Surface =
  | 'asphalt'
  | 'concrete'
  | 'paving'
  | 'grass'
  | 'soil'
  | 'leaves'
  | 'sand'
  | 'rock'
  | 'vinyl'
  | 'terrazzo'
  | 'tile'
  | 'wood'
  | 'carpet'
  | 'rubber'
  | 'stairs'
  | 'deck'
/** 지금 있는 방. 소리의 울림이 읽는다. kind는 평면의 방 종류(scripts/kit/plan.py)이거나 bus(버스 안) */
export interface Room {
  kind: string
  /** 바닥 넓이(㎡)와 천장 높이(m) */
  area: number
  height: number
}
/** 한쪽 방향의 나무들. 무게 가운데와, 얼마나 가깝고 많은지(0~1) */
export interface Foliage extends Point {
  amount: number
}
/** 소리의 크기(0~1). ambience = 바탕 소리, effects = 발소리와 문처럼 일이 있을 때 나는 소리 */
export interface Volumes {
  master: number
  ambience: number
  effects: number
}

/** 기능들이 함께 쓰는 문맥. 기능은 서로를 모르고 이것만 안다. */
export interface CampusContext {
  renderer: WebGPURenderer
  scene: Scene
  camera: PerspectiveCamera
  params: URLSearchParams
  /** 지면 높이(m). 정밀한 바닥을 아는 기능이 있으면 그 값, 없으면 지형 격자를 보간한 값 */
  groundAt(x: number, z: number): number
  /** 지금 시간대. 0 = 낮, 1 = 밤 */
  night(): number
  /** 품질 배율(0.5~1.5). 거리와 개수에 곱한다. smallTextures면 그림을 작은 판으로 받는다 */
  quality: {
    distance: number
    smallTextures: boolean
    /** 시간 누적이 있어 잡음을 부드럽게 섞을 수 있는지 */
    traa: boolean
    /** 풀과 낙엽의 양(0이면 없다) */
    grass: number
    /** 유리에 비친 맞은편을 찾는 걸음 수. 많을수록 비친 윤곽이 매끈하다 */
    mirrorSteps: number
    /** 벽의 얼룩과 잔 설비(홈통, 난간)를 받고, 옥상의 설비를 자세히 그릴지 */
    fittings: boolean
  }
  /** 실시간 실내등을 켤 수 있는 화질인지. 아니면 구워 둔 빛만 쓴다 */
  roomLights: boolean
  /**
   * 하늘 가림을 재질이 주는 하늘빛(재질의 envNode에 넣는다). open = (지평선 쪽, 그 위)의 열린 정도.
   * indoor면 open.x가 막힘 없는 수평면에 견준 하늘빛의 몫이다(구운 빛 지도의 값)
   * around면 매끈한 면이 하늘 대신 맞은편 건물과 땅을 비춘다(shared/tsl/surroundings.ts)
   */
  skyLight(open: unknown, indoor?: boolean, around?: boolean): unknown
  /** 하늘 환경맵을 한 방향으로 읽은 휘도 */
  skyRadiance(dir: unknown, rough: unknown): unknown
  /** 지금 카메라의 사정. 앱이 프레임마다 채운다(기능은 서로를 모르므로 여기서 읽는다) */
  where: { indoors: boolean; walking: boolean; onFoot: boolean }
  /** 효과음 하나를 낸다(문, 승강기, 스위치...). at = 소리가 나는 자리. 없으면 듣는 사람에게서 난다. 소리 기능이 없으면 아무 일도 없다 */
  sound(name: string, at?: Point): void
  /**
   * 이어지는 소리(bus 엔진, car 승용차, ship 발전기, flag 깃발)를 그 자리에서 낸다. 나는 동안 계속 부르고, 부르기를 멈추면 저절로 잦아든다.
   * power = 버스와 승용차는 빠르기(m/s), 나머지는 세기(0~1). 같은 것이 여럿이면 key로 가른다
   */
  soundLoop(name: string, at: Point, power: number, key?: number): void
  /** 지금 있는 방. 밖이거나 모르면 null */
  room(): Room | null
  /** 지금 디딘 바닥. 모르면 null */
  surface(): Surface | null
  /** 둘레의 나무를 네 방향으로 묶은 것. 나무가 없으면 빈 배열 */
  foliage(): Foliage[]
  /** 카메라를 한 자리로 옮긴다(승강기, 앉기). seat = 선 눈높이보다 낮아진 만큼(m). 주면 앉은 것으로 두고, 움직이면 다시 일어선다 */
  moveTo(eye: Vector3, at: Vector3, seat?: number): void
  /** 걷는 채로 가까운 자리까지 미끄러져 가서 바라본다(게시판 앞에 마주 서기) */
  approach(eye: Vector3, at: Vector3): void
}

/** 다가가면 뜨는 할 일 하나. choices가 있으면 고르게 한다(승강기의 층) */
export interface Prompt {
  /** 비어 있으면 할 일 없이 note만 보여 준다 */
  label: string
  /** 바라보는 것의 이름(방 번호판, 시계) */
  note?: string
  run?(): void
  choices?: { label: string; run(): void }[]
}

/** 건물 정보 창에 적는 것. 층수의 출처(src): gosi = 고시의 시설 조서, seen = 거리 사진으로 센 것, guess = 추정 */
export interface BuildingFacts {
  floors: number
  basement: number
  /** 연면적(㎡). 모르면 0 */
  gross: number
  src: 'gosi' | 'seen' | 'guess'
  /** 걸어 들어갈 수 있는 층(아래층부터). rooms = 그 층의 방(추정), go = 그 층으로 간다 */
  levels: { name: string; rooms: string; go(): void }[]
}

export interface Feature {
  name: string
  update?(dt: number, now: number): void
  /** 자료를 더 받는 중이면 true */
  busy?(): boolean
  /**
   * 걷는 동안의 충돌과 바닥. from = 지금 눈의 자리, to = 가려는 자리. 실제로 설 자리를 돌려준다.
   * 디딘 바닥을 알면(건물 안의 층, 계단) y를 눈높이로 고쳐 주고, 모르면 to의 y를 그대로 둔다
   */
  walk?(from: Vector3, to: Vector3): Vector3
  /** 정밀한 바닥 높이. 모르는 자리면 null */
  groundAt?(x: number, z: number): number | null
  /** 카메라가 이 기능이 아는 건물 안에 있는지. 안에서는 바깥 건물의 이름표를 띄우지 않는다 */
  indoors?(): boolean
  /** 지금 자리에서 할 수 있는 일. 없으면 null */
  prompt?(): Prompt | null
  /** 지금 있는 곳의 이름(건물, 층, 방). 밖이면 null */
  place?(): string | null
  /** 효과음과 이어지는 소리를 낸다(소리 기능) */
  sound?(name: string, at?: Point): void
  soundLoop?(name: string, at: Point, power: number, key?: number): void
  /** 지금 있는 방과 디딘 바닥, 둘레의 나무. 아는 기능만 답한다 */
  room?(): Room | null
  surface?(): Surface | null
  foliage?(): Foliage[]
  /** 시설 번호의 정보. 모르면 null */
  about?(id: string): Promise<BuildingFacts | null>
  /** 시선(화면을 누른 자리)이 처음 닿는 건물의 시설 번호. 땅이나 다른 건물에 가렸으면 null */
  pick?(from: Vector3, dir: Vector3): Promise<string | null>
  /** 소리를 켜고 끈다(소리 기능) */
  setSound?(on: boolean): void
  setVolumes?(v: Volumes): void
  /** 실내등을 켜고 끈다 */
  setLamps?(on: boolean): void
}

export type CreateFeature = (ctx: CampusContext) => Promise<Feature>
