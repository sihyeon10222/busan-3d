/** 사람 원형은 열여덟 가지뿐이라 옷 색을 바꾸지 않으면 같은 사람이 줄지어 선 것처럼 보인다. 색은 선형값의 제곱근 x 255. */
const root = (c: number[][]) => c.map((v) => v.map((x) => Math.sqrt(x) * 255))
const TROUSERS = root([
  [0.03, 0.035, 0.05],
  [0.018, 0.018, 0.02],
  [0.27, 0.215, 0.15],
  [0.11, 0.115, 0.12],
  [0.095, 0.13, 0.2],
  [0.075, 0.075, 0.05],
  [0.4, 0.385, 0.35],
  [0.045, 0.05, 0.075],
])
/** 머리카락에 곱하는 밝기(제곱근). 검정이 가장 많고 갈색과 흰머리가 섞인다 */
const HAIR = [
  [1, 1, 1],
  [1, 1, 1],
  [1.45, 1.25, 1.1],
  [1.8, 1.45, 1.2],
  [1, 1, 1],
  [2.5, 2.5, 2.6],
]
const SKIN = [1, 0.93, 1.05, 0.97, 1.02]
/** 원형 좌표에서 허리의 높이(m). 이 아래의 옷감이 바지다 */
const WAIST = 0.98
const KIND = { skin: 1, cloth: 2, hair: 3 }

/** 사람 i의 n번째 정점 색을 바꾼다. tinted는 윗옷처럼 이미 인스턴스 색을 받은 정도, y는 원형에서의 높이. */
export const dress = (col: Uint8Array, n: number, i: number, kind: number, tinted: number, y: number) => {
  const o = n * 4
  if (kind === KIND.cloth && tinted < 0.5 && y < WAIST) {
    const c = TROUSERS[(i * 7) % TROUSERS.length]
    // 원형의 명암(주름, 솔기)은 남긴다
    const shade = 0.8 + 0.4 * Math.min(1, (col[o] + col[o + 1] + col[o + 2]) / 300)
    for (let k = 0; k < 3; k++) col[o + k] = Math.min(255, c[k] * shade)
  } else if (kind === KIND.hair) {
    const c = HAIR[(i * 5) % HAIR.length]
    for (let k = 0; k < 3; k++) col[o + k] = Math.min(255, col[o + k] * c[k])
  } else if (kind === KIND.skin) {
    const c = SKIN[(i * 3) % SKIN.length]
    for (let k = 0; k < 3; k++) col[o + k] = Math.min(255, col[o + k] * c)
  }
}
