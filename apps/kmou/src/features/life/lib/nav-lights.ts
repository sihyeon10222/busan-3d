/** 배의 항해등(국제해상충돌예방규칙). 등마다 보이는 각이 정해져 있어, 보이는 색으로 배가 가는 쪽을 안다 */
export interface NavLight {
  /** 배의 길이를 1로 본 자리: 앞, 위, 오른쪽(우현) */
  at: [number, number, number]
  color: 'red' | 'green' | 'white'
  /** 뱃머리에서 오른쪽으로 잰 각(도)의 범위에서만 보인다 */
  arc: [number, number]
}

const MAST: [number, number] = [-112.5, 112.5]
const ALL: [number, number] = [-181, 181]
const STERN: [number, number] = [112.5, 247.5]
const sides = (x: number, y: number, z: number): NavLight[] => [
  { at: [x, y, z], color: 'green', arc: [0, 112.5] },
  { at: [x, y, -z], color: 'red', arc: [-112.5, 0] },
]

/** 종류마다의 등. 50m 넘는 배는 뒤 돛대에 흰 등을 하나 더, 앞의 것보다 높게 단다 */
const UNDERWAY: Record<string, NavLight[]> = {
  container_ship: [
    { at: [0.442, 0.128, 0], color: 'white', arc: MAST },
    { at: [-0.308, 0.228, 0], color: 'white', arc: MAST },
    ...sides(-0.235, 0.17, 0.083),
    { at: [-0.49, 0.075, 0], color: 'white', arc: STERN },
  ],
  fishing_boat: [{ at: [-0.226, 0.475, 0], color: 'white', arc: MAST }, ...sides(-0.05, 0.3, 0.09), { at: [-0.48, 0.15, 0], color: 'white', arc: STERN }],
  tug: [{ at: [0.123, 0.452, 0], color: 'white', arc: MAST }, ...sides(0.1, 0.325, 0.12), { at: [-0.46, 0.14, 0], color: 'white', arc: STERN }],
}
/** 닻을 내린 배: 사방에서 보이는 흰 등을 앞에 하나, 뒤에 그보다 낮게 하나 */
const ANCHORED: NavLight[] = [
  { at: [0.44, 0.13, 0], color: 'white', arc: ALL },
  { at: [-0.48, 0.09, 0], color: 'white', arc: ALL },
]

export const lightsOf = (kind: string, anchored: boolean) => (anchored ? ANCHORED : (UNDERWAY[kind] ?? []))

/** 배에서 본 보는 이의 방위(도): 뱃머리 0, 오른쪽 90. yaw는 three의 y축 회전(0이면 +x, 동쪽을 본다) */
export const bearing = (yaw: number, dx: number, dz: number) => {
  const forward = dx * Math.cos(yaw) - dz * Math.sin(yaw)
  const right = dx * Math.sin(yaw) + dz * Math.cos(yaw)
  return (Math.atan2(right, forward) * 180) / Math.PI
}

export const visible = (l: NavLight, angle: number) => (angle >= l.arc[0] && angle <= l.arc[1]) || (angle + 360 >= l.arc[0] && angle + 360 <= l.arc[1])
