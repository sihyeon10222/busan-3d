import type { PlaceLook } from '../features/look'

type Spot = PlaceLook & { pos: number[]; back: number[]; loose?: boolean; ev?: number }

export interface Eye {
  x: number
  y: number
  z: number
  ground: number
  /** 보는 방향(three 기준 라디안) */
  yaw: number
}

/** 하늘 화각의 노출(views.json의 w1~w7). 정해 둔 화각이 없는 자리의 기준이다 */
const AIR = 1.6
/** 눈높이에서 더 여는 양(스톱). 건물 사이에서는 그늘이 화면을 더 차지한다 */
const STREET = 0.25
/** 정해 둔 화각이 닿지 않는 자리가 기본값에 주는 무게. 화각에서 그 화각의 닿는 거리(reach)의 1.3배쯤 떨어진 것과 같다 */
const BASE_WEIGHT = 1 / (0.05 + 1.3 * 1.3) ** 2

const height = (y: number, ground: number) => Math.max(2, y - Math.max(0, ground))
const yawOf = (back: number[]) => Math.atan2(back[0], back[2])

/** 정해 둔 화각이 없는 자리의 노출. 높이만으로 정한다 */
export const baseExposure = (h: number) => {
  const t = Math.min(1, Math.max(0, (h - 8) / 52))
  return AIR + STREET * (1 - t * t * (3 - 2 * t))
}

/** 화각이 그 자리에 미치는 무게. far = 수평 거리 / 닿는 거리, rise = 높이의 로그 차, turn = 보는 방향의 차(라디안) */
export const spotWeight = (far: number, rise: number, turn: number) => 1 / (0.05 + far * far + rise * rise + turn * turn * 0.5) ** 2

/**
 * 정해진 장소를 벗어나 돌아다닐 때의 노출. 화각마다 노출을 따로 맞췄으므로(골목 4.6, 하늘 1.6)
 * 자리·높이·방향이 가까운 화각일수록 크게 섞어, 눈이 밝기에 익듯 이어지게 한다.
 * 화각에서 멀어지면 높이로 정한 기본값으로 돌아간다. 그러지 않으면 정해 둔 화각이 없는 바닷가 눈높이가 먼 골목 화각들의 평균으로 열려 하얗게 뜬다.
 * 노출을 맞추지 않은 장소(loose)는 섞지 않는다. 섞으면 그 임시값이 가까운 구역 화각 둘레의 밤과 해질녘 노출을 흔든다.
 */
export const createPlaceLight = (views: Spot[], groundAt: (x: number, z: number) => number) => {
  const spots = views.filter((v) => !v.loose).map((v) => ({ v, h: height(v.pos[1], groundAt(v.pos[0], v.pos[2])), yaw: yawOf(v.back) }))
  return (eye: Eye): PlaceLook => {
    const h = height(eye.y, eye.ground)
    let sum = BASE_WEIGHT
    let exposure = baseExposure(h) * BASE_WEIGHT
    for (const s of spots) {
      const reach = 250 + 1.5 * Math.min(h, s.h)
      const far = Math.hypot(s.v.pos[0] - eye.x, s.v.pos[2] - eye.z) / reach
      const rise = Math.log(h / s.h) / 0.7
      const turn = Math.abs(((s.yaw - eye.yaw + 3 * Math.PI) % (2 * Math.PI)) - Math.PI)
      const k = spotWeight(far, rise, turn)
      sum += k
      exposure += s.v.exposure * k
    }
    return { exposure: exposure / sum }
  }
}

type Row = { pos: number[]; back: number[]; exposure?: number; ev?: number }

/**
 * 노출이 적히지 않은 장소(도시 전역으로 넓힌 새 장소)를 loose로 표시하고 하늘 화각의 값을 넣어 둔다.
 * 지형을 받기 전에도 첫 화면의 빛을 만들 수 있어야 해서 먼저 채우고, 제값은 settleExposure가 넣는다.
 */
export const openViews = <V extends Row>(rows: V[]) => rows.map((v) => (v.exposure === undefined ? { ...v, exposure: AIR, loose: true } : v)) as (V & Spot)[]

/**
 * loose인 장소에, 그 자리에서 그 방향을 볼 때 자유 이동이 쓰는 노출을 적는다. 도착한 뒤 움직이기 시작해도 밝기가 튀지 않는다.
 * ev = 그 장소만 더 여는 양(스톱). 가까운 구역 골목의 값을 물려받아 해질녘에 하얗게 뜨는 곳만 화면을 보고 적는다(낮에는 쓰지 않는다)
 */
export const settleExposure = (views: Spot[], groundAt: (x: number, z: number) => number) => {
  const at = createPlaceLight(views, groundAt)
  for (const v of views) {
    if (v.loose) v.exposure = at({ x: v.pos[0], y: v.pos[1], z: v.pos[2], ground: groundAt(v.pos[0], v.pos[2]), yaw: yawOf(v.back) }).exposure + (v.ev ?? 0)
  }
}
