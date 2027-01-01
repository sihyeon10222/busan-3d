import { hash3, stepBl } from '../../../shared/tsl/math'
import { float, mix, select, uint, uniform, uvec3, vec3, type N } from '../../../shared/tsl/tsl'
import { stripes } from './facade-pattern'

/** 가게가 없는 1층을 채우는 스위치. 0이면 민무늬 통유리로 돌아간다 */
export const emptyFront = uniform(1)

/** 유리를 가리는 것의 누적 몫: 불투명 시트, 세로 블라인드, 내려 둔 롤 블라인드. 나머지는 안이 들여다보인다 */
export const COVERS = { sheet: 0.34, slats: 0.55, roll: 0.72 } as const

/** 시트지의 색(선형): 반투명 흰색, 옅은 회색, 베이지, 짙은 회색, 나무색. 한 건물은 한 색을 쓴다 */
const SHEETS = [
  [0.5, 0.52, 0.52],
  [0.34, 0.35, 0.36],
  [0.46, 0.42, 0.34],
  [0.07, 0.075, 0.08],
  [0.2, 0.13, 0.08],
] as const

interface Lobby {
  seed: N
  /** 칸마다의 난수 셋 */
  roll: N
  /** 바닥선에서의 높이(m)와 벽을 따라간 거리(m) */
  height: N
  along: N
  /** 화소 하나가 벽에서 덮는 폭(m) */
  footprint: N
  on: N
}

/** 빈 1층의 유리 안쪽을 가린 것. share = 가린 몫(0~1), color = 그 색(선형) */
export const lobbyCover = (o: Lobby) => {
  const house = hash3(uvec3(o.seed, uint(601), uint(13))).toVar('lobbyHouse')
  const sheetColor = SHEETS.slice(0, -1).reduceRight<N>(
    (acc, c, i) => select(house.x.lessThan((i + 1) / SHEETS.length), vec3(...c), acc),
    vec3(...SHEETS[SHEETS.length - 1]),
  )
  // 시트는 바닥부터 눈높이 위까지 붙이고, 어떤 건물은 끝까지 가린다
  const edge = select(house.y.lessThan(0.45), float(9), house.z.mul(0.7).add(1.5))
  const sheet = stepBl(o.height, edge.add(0.02), edge)
  // 블라인드의 날개 사이로 어두운 방이 비친다
  const slat = mix(float(1), float(0.72), stripes(o.along, 0.1, 0.022, o.footprint))
  const sill = o.roll.z.mul(1.6).add(0.5)
  const rolled = stepBl(o.height, sill, sill.add(0.02))
  const fabric = mix(vec3(0.44, 0.42, 0.37), vec3(0.3, 0.31, 0.32), house.z)
  const pick = o.roll.y.mul(7.31).fract()
  const isSheet = pick.lessThan(COVERS.sheet)
  const isSlats = pick.lessThan(COVERS.slats)
  const isRoll = pick.lessThan(COVERS.roll)
  const share = select(isSheet, sheet.mul(0.96), select(isSlats, float(0.92), select(isRoll, rolled.mul(0.95), float(0)))).mul(o.on)
  const color = select(isSheet, sheetColor, select(isSlats, fabric.mul(slat).mul(0.85), fabric))
  return { share: share.toVar('lobbyShare'), color }
}
