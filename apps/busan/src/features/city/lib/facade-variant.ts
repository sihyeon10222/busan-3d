import { hash3, modFloor } from '../../../shared/tsl/math'
import { float, floor, select, uint, uvec3, type N } from '../../../shared/tsl/tsl'

/**
 * 외벽 그림의 변형 여덟 칸의 약속(scripts/tiles/make_atlas.py).
 * 0~3 = 주 변형, 4~7 = 보조 변형. 몫이 1인 종류(가게 앞, 주거 1층)는 칸마다 여덟 가운데서 고른다.
 */
export const VARIANTS = { main: 4, sub: 4, perFamily: 8 } as const
/** 주거 1층(entry)에서 문이 서는 열의 간격과 문·그 밖의 변형 */
export const ENTRY = { every: 3, doors: [0, 1, 4, 7], others: [2, 3, 5, 6] } as const
/** 방범창의 살이 그려진 종류와 변형(make_atlas.py에서 c.bars()를 부르는 칸. home은 18번, entry는 17번) */
export const CAGED = [
  { fam: 18, variants: [0, 1, 4, 6, 7] },
  { fam: 17, variants: [7] },
] as const
/** 생성기가 1층 칸을 앞 길의 높이에 놓았다는 표시(tile_frontage.py의 GROUNDED). 세대 주기 per 자리에 적혀 온다 */
export const GROUNDED = 7

/** 건물의 난수 둘(0~1)과 열의 난수 둘로 변형을 고른다. 셰이더와 같은 식의 숫자판 */
export const variantNumber = (o: { share: number; building: [number, number]; column: [number, number] }) => {
  const pick = (roll: number, n: number) => Math.min(Math.floor(roll * n), n - 1)
  if (o.share >= 1) return pick(o.column[1], VARIANTS.perFamily)
  return o.column[0] < o.share ? VARIANTS.main + pick(o.building[1], VARIANTS.sub) : pick(o.building[0], VARIANTS.main)
}

export const entryNumber = (o: { door: boolean; building: number; column: number }) => {
  const from: readonly number[] = o.door ? ENTRY.doors : ENTRY.others
  return from[Math.min(Math.floor((o.door ? o.building : o.column) * from.length), from.length - 1)]
}

interface Wall {
  seed: N
  fam: N
  /** 벽마다 다른 정수 열쇠 */
  key: N
  col: N
  /** 같은 무늬가 되풀이되는 열의 수(아파트의 세대). 0이면 되풀이하지 않는다 */
  per: N
  wallHash: N
  /** 이 종류에서 보조 변형을 쓰는 열의 몫 */
  share: N
  /** 주거 1층의 종류 번호. 그 종류가 없는 옛 그림이면 -1 */
  entry: number
  /** 생성기가 길 높이에 놓은 칸이면 1. entry는 모두 문이다 */
  grounded?: N
}

/**
 * 한 건물은 창을 한두 가지만 쓰고 층마다 같은 자리에 놓는다.
 * 주 변형과 보조 변형은 건물의 씨앗에서만 정하고(벽이 달라도 같다), 어느 열이 보조인지는 열 번호로 정해 모든 층이 같다.
 */
export const pickVariant = (w: Wall): N => {
  const building = hash3(uvec3(w.seed, w.fam, uint(91))).toVar('variantOfBuilding')
  const grounded = w.grounded ?? float(0)
  const turn = select(w.per.greaterThan(0.5).and(grounded.lessThan(0.5)), modFloor(w.col, w.per.max(1)), w.col)
  const column = hash3(uvec3(uint(turn.add(4096)), uint(4096), w.key.add(uint(17)))).toVar('variantOfColumn')
  const each = floor(column.y.mul(VARIANTS.perFamily)).min(VARIANTS.perFamily - 1)
  const main = floor(building.x.mul(VARIANTS.main)).min(VARIANTS.main - 1)
  const sub = floor(building.y.mul(VARIANTS.sub))
    .min(VARIANTS.sub - 1)
    .add(VARIANTS.main)
  let out: N = select(w.share.greaterThan(0.999), each, select(column.x.lessThan(w.share), sub, main))
  if (w.entry >= 0) {
    // 문은 벽마다 세 칸에 한 번. 그 밖의 칸은 작은 창, 차고, 민벽
    const door = modFloor(w.col, float(ENTRY.every)).equal(floor(w.wallHash.mul(ENTRY.every)).min(ENTRY.every - 1))
    const among = (list: readonly number[], roll: N): N =>
      list.reduce<N>((acc, v, i) => select(roll.mul(list.length).greaterThanEqual(i), float(v), acc), float(list[0]))
    out = select(w.fam.equal(uint(w.entry)), select(door.or(grounded.greaterThan(0.5)), among(ENTRY.doors, building.z), among(ENTRY.others, column.y)), out)
  }
  return out
}

/**
 * 가게가 없는 상가·업무 건물의 1층(podium의 맨 아랫줄)이 빌려 쓰는 가게 앞의 그림과 변형(make_atlas.py의 shopfront).
 * mark = 생성기가 세대 주기(per) 자리에 적어 보내는 표시(tile_shops.py의 LOBBY_MARK). 주차 건물과 경기장도 같은 종류(podium)라 종류만으로는 가르지 못한다.
 * 고정창만 되풀이되면 빈 통유리가 수십 m 이어진다. 문, 내린 셔터, 철문과 작은 창을 섞는다. 같은 번호가 여럿이면 그만큼 자주 나온다
 */
export const LOBBY = { mark: 4, fam: 14, variants: [0, 5, 3, 4, 1, 5, 6, 4, 7, 0] } as const

/** 난수(0~1)가 고르는 1층 변형. 셰이더와 같은 식의 숫자판 */
export const lobbyVariant = (roll: number) => LOBBY.variants[Math.min(Math.floor(roll * LOBBY.variants.length), LOBBY.variants.length - 1)]
