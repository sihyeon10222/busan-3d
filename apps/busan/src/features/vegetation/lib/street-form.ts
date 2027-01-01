/** 자리로 정한 0~1 난수. 같은 나무는 타일 단계(a, c)가 바뀌어도 같은 모양이어야 한다 */
export const placeNoise = (x: number, z: number, k: number) => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453
  return v - Math.floor(v)
}

/** 종류마다의 수관 폭 배율. 길가의 느티와 플라타너스는 가지를 쳐서 원형보다 좁다 */
const SLIM: Record<string, number> = { zelkova: 0.82, plane: 0.8, camphor: 0.84, cherry: 0.92, ginkgo: 0.92 }

/** 자료를 만들 때 이 상자 밖의 가로수를 1.22배 키웠다(scripts/tiles/tile_geom.py의 scatter). 플라타너스가 13m가 되어 사진의 가로수보다 크다 */
const BOX = { x0: 1000, x1: 6000, z0: -7000, z1: -2000 }
const BOOST = 1.22

/** 늘푸른 나무의 잎 색은 원형에서 활엽수의 절반이라 홀로 서면 검은 덩어리로 보인다. 색 곱수를 올린다 */
const LIFT: Record<string, number> = { camphor: 1.5, holly: 1.45, black_pine: 1.35, needle: 1.3 }
export const leafLift = (kind: string) => LIFT[kind.replace(/_[a-z]$/, '')] ?? 1

export interface StreetForm {
  /** 원래 배율에 곱하는 값 */
  wide: number
  tall: number
}

/**
 * 가로수 한 그루의 키와 폭. null이면 비운 자리다(뽑혀 나간 자리, 공사한 자리).
 * 자료의 가로수는 한 길의 나이가 같고 흔들림이 10%라 같은 나무를 찍어 놓은 것처럼 보인다.
 */
export const streetForm = (kind: string, x: number, z: number): StreetForm | null => {
  if (placeNoise(x, z, 11) < 0.08) return null
  const base = kind.replace(/_[a-z]$/, '')
  const back = x >= BOX.x0 && x < BOX.x1 && z >= BOX.z0 && z < BOX.z1 ? 1 : 1 / BOOST
  // 새로 심은 어린 나무
  const young = placeNoise(x, z, 12) < 0.09 ? 0.62 : 1
  const tall = back * young * (0.86 + placeNoise(x, z, 13) * 0.36)
  const wide = tall * (0.84 + placeNoise(x, z, 14) * 0.3) * (SLIM[base] ?? 1) * (young < 1 ? 0.8 : 1)
  return { wide, tall }
}

/** 줄지어 선 이웃을 찾는 거리(m) */
const NEXT = { from: 3.5, to: 17 }

/**
 * 줄지어 선 나무마다 줄의 방위(라디안). 홀로 섰거나 공원처럼 흩어진 나무는 NaN이다. 보호판은 보도의 줄에 맞춰 놓는다.
 * at = x, z를 번갈아 적은 자리
 */
export const rowAngles = (at: Float32Array | number[]) => {
  const n = at.length / 2
  const cells = new Map<string, number[]>()
  const cell = (v: number) => Math.floor(v / NEXT.to)
  for (let i = 0; i < n; i++) {
    const key = `${cell(at[i * 2])}_${cell(at[i * 2 + 1])}`
    const list = cells.get(key)
    if (list) list.push(i)
    else cells.set(key, [i])
  }
  const out = new Float32Array(n).fill(NaN)
  for (let i = 0; i < n; i++) {
    const x = at[i * 2]
    const z = at[i * 2 + 1]
    let best = NEXT.to
    let angle = NaN
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const j of cells.get(`${cell(x) + a}_${cell(z) + b}`) ?? []) {
          const dx = at[j * 2] - x
          const dz = at[j * 2 + 1] - z
          const d = Math.hypot(dx, dz)
          if (j === i || d < NEXT.from || d >= best) continue
          best = d
          // 세로축 회전은 x축을 -z 쪽으로 돌린다(three)
          angle = Math.atan2(-dz, dx)
        }
    out[i] = angle
  }
  return out
}
