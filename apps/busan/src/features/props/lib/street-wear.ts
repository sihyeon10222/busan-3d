/**
 * 길 가는 사람의 웃옷 색(선형)과 나오는 몫. 사진 속 행인은 검정, 남색, 회색, 베이지가 대부분이고 원색은 드물다.
 * 타일에 구운 색(원색이 많다)은 쓰지 않고 자리에서 뽑은 난수로 고른다.
 */
const WEAR: [number, [number, number, number]][] = [
  [0.24, [0.016, 0.016, 0.018]],
  [0.13, [0.045, 0.046, 0.05]],
  [0.15, [0.016, 0.024, 0.05]],
  [0.11, [0.13, 0.132, 0.135]],
  [0.09, [0.29, 0.235, 0.165]],
  [0.09, [0.52, 0.5, 0.46]],
  [0.05, [0.085, 0.082, 0.045]],
  [0.05, [0.085, 0.05, 0.03]],
  [0.04, [0.06, 0.095, 0.16]],
  [0.02, [0.13, 0.02, 0.026]],
  [0.02, [0.36, 0.2, 0.19]],
  [0.01, [0.03, 0.075, 0.05]],
]

/** 자리마다 정해진 0~1 난수. 다시 받아도 같은 사람이 같은 옷을 입는다 */
export const rollAt = (x: number, z: number, salt = 0) => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453
  return v - Math.floor(v)
}

/** 수영복의 색(선형). 한낮의 해 아래에서 하얗게 뜨지 않게 가장 밝은 것도 0.5에서 멈춘다 */
const BIKINI: typeof WEAR = [
  [0.15, [0.46, 0.055, 0.045]],
  [0.13, [0.014, 0.014, 0.017]],
  [0.12, [0.018, 0.035, 0.12]],
  [0.11, [0.42, 0.4, 0.365]],
  [0.1, [0.5, 0.12, 0.19]],
  [0.09, [0.02, 0.17, 0.115]],
  [0.09, [0.5, 0.29, 0.035]],
  [0.08, [0.09, 0.27, 0.43]],
  [0.07, [0.5, 0.17, 0.05]],
  [0.06, [0.2, 0.025, 0.045]],
]
const TRUNKS: typeof WEAR = [
  [0.26, [0.016, 0.03, 0.085]],
  [0.2, [0.016, 0.016, 0.018]],
  [0.15, [0.025, 0.14, 0.16]],
  [0.13, [0.06, 0.075, 0.04]],
  [0.11, [0.34, 0.045, 0.035]],
  [0.08, [0.07, 0.2, 0.36]],
  [0.07, [0.36, 0.33, 0.27]],
]
/** 남자의 원형(scripts/web/beach_people.py의 female=0) */
const MEN = new Set(['shore_walk_b', 'shore_walk_e', 'shore_stand_c', 'shore_sit_b', 'shore_lie_c', 'shore_dip_b'])

/** 해변 원형의 수영복 색 */
export const swimwearOf = (name: string, roll: number, shade = 0.5) => pickOf(MEN.has(name) ? TRUNKS : BIKINI, roll, shade)

/** 0~1의 난수로 고른 웃옷의 색. 인스턴스 색의 부호화(제곱근 0~255)로 준다. shade(0~1)는 같은 색 안의 짙고 옅음 */
export const wearOf = (roll: number, shade = 0.5) => pickOf(WEAR, roll, shade)

const pickOf = (table: typeof WEAR, roll: number, shade: number): [number, number, number] => {
  let left = roll * table.reduce((n, [w]) => n + w, 0)
  const pick = table.find(([w]) => (left -= w) < 0) ?? table[0]
  return pick[1].map((c) => Math.round(Math.sqrt(c * (0.75 + shade * 0.5)) * 255)) as [number, number, number]
}
