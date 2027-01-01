/** 풀이나 낙엽 한 겹의 짜임 */
export interface Layer {
  /** 카메라에서 이 거리(m)까지 선다 */
  reach: number
  /** 1㎡에 놓는 포기의 수 */
  density: number
}

/** 보이는 부채꼴을 덮는 네모의 한 변 / 거리. 가로 시야각 62도의 부채꼴은 눈앞 0.58에 가운데를 둔 반지름 0.6의 원에 든다 */
export const COVERAGE = 1.3
const AHEAD = 0.58

/**
 * 카메라 앞의 네모를 칸으로 나눈 것. 칸 하나에 포기 하나가 선다.
 * 네모가 움직여도 칸의 번호는 세계에 붙어 있어, 한 자리의 포기는 언제 보아도 같은 포기다(미끄러지거나 바뀌지 않는다).
 */
export const plot = ({ reach, density }: Layer) => {
  const side = Math.ceil(reach * COVERAGE * Math.sqrt(density))
  return { side, cell: 1 / Math.sqrt(density) }
}

/** 네모의 왼쪽 위 칸의 번호. eye = 눈의 x, z, ahead = 보는 방향의 x, z(내려다보면 짧아진다) */
export const corner = (eye: readonly [number, number], ahead: readonly [number, number], reach: number, { side, cell }: { side: number; cell: number }) =>
  [0, 1].map((k) => Math.floor((eye[k] + ahead[k] * reach * AHEAD) / cell - side / 2)) as [number, number]

/** 인스턴스 번호가 맡는 세계의 칸(셰이더의 cellOf와 같은 식). 네모가 한 칸 움직이면 빠져나간 한 줄만 반대쪽으로 옮겨 간다 */
export const cellOf = (index: number, first: readonly [number, number], side: number): [number, number] => {
  const wrap = (v: number) => ((v % side) + side) % side
  return [first[0] + wrap((index % side) - first[0]), first[1] + wrap(Math.floor(index / side) - first[1])]
}
