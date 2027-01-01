/** 사라지는 거리는 제곱근으로 줄여 표면 속성의 남는 7비트에 담는다(16km까지). prop-material.ts가 푼다. */
export const packReach = (m: number) => Math.min(127, Math.round(Math.sqrt(m)))

/** 입간판의 판. 가게 이름은 타일에 구워져 있어(city/lib/sign-boards.ts) 판을 빼면 이름만 허공에 남는다 */
export const isBoard = (name: string) => name === 'sign_a' || name === 'sign_x'
/** 판의 단계마다 그리는 거리(m) */
export const BOARD_UNTIL = [30, 110]
/** 거리의 물건을 끄는 기기 단계에서도 판은 이 배율까지 그린다. 휴대폰 기본 단계의 처음 화질(거리 배율 0.38)에서 30m 안팎이다 */
const LEAST = 0.7

/** 거리 물건의 배율(기기 단계의 street.props)에서 이 물건이 쓸 배율. 0이면 그리지 않는다 */
export const streetScale = (name: string, props: number) => (isBoard(name) ? Math.max(props, LEAST) : props)

/** 판이 사라지는 거리(m, zoom을 곱하기 전). 담았다 푼 값이어야 이름이 판과 같은 자리에서 사라진다 */
export const boardReach = (props: number) => packReach(BOARD_UNTIL[1] * streetScale('sign_a', props)) ** 2
