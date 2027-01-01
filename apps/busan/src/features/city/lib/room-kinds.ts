/**
 * 가게 안의 실내 그림(외벽 배열의 끝에 붙은 층. scripts/tiles/shop_rooms.py).
 * 업종 하나가 층 둘을 쓴다: 첫 층 a = 안쪽 벽, b = 가운데 놓인 것 / 둘째 층 a = 옆벽, b = 유리에 붙인 것
 */
export interface RoomLayers {
  /** 배열에서 실내가 시작하는 층. 이 앞까지가 외벽 그림(종류 x 변형 8)이다 */
  first: number
  layers: number
  /** 그림 한 장의 폭과 높이(m) */
  wide: number
  tall: number
}

/** 외벽 그림만의 층 수. 종류의 수와 창 아래턱 표는 이것으로 센다(전체 층 수로 세면 실내가 외벽 종류로 읽힌다) */
export const wallLayers = (layers: number, rooms?: RoomLayers) => rooms?.first ?? layers

/**
 * 업종의 누적 몫. 차례는 shop_rooms.py의 KINDS: 편의점·슈퍼, 옷, 카페, 식당, 미용실, 약국·안경, 철물·잡화, 사무실·부동산, 진열장, 빵·반찬.
 * 칸의 실제 업종을 몰라 난수로 고르므로, 어느 간판 밑에 있어도 어긋나 보이지 않는 식당·잡화·사무실에 몫을 많이 준다
 */
export const ROOM_CUTS = [0.12, 0.18, 0.31, 0.5, 0.56, 0.62, 0.75, 0.88, 0.94, 1] as const

/**
 * 생성기가 가게 칸에 실제 업종을 적어 보내는 표시(scripts/tiles/shop_kinds.py). 세대 주기 자리(per)가 low면 업종 = 유리색 번호, high면 그 번호 + 8이다.
 * 둘 다 "바닥선이 이미 길의 높이"(GROUNDED)라는 뜻을 함께 갖는다
 */
export const SHOP_MARK = { low: 6, high: 5 } as const

/** 사무실·부동산의 번호 */
export const OFFICE = 7

/** 난수(0~1)가 고르는 업종. 셰이더와 같은 식의 숫자판 */
export const roomKind = (roll: number) => {
  const i = ROOM_CUTS.findIndex((c) => roll < c)
  return i < 0 ? ROOM_CUTS.length - 1 : i
}
