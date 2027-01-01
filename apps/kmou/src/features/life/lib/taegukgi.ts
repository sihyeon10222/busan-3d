/**
 * 태극기의 한 점의 색. 대한민국국기법 시행령의 비율대로 셈으로 그린다(그림 파일이 아니다).
 * 가로 : 세로 = 3 : 2, 태극의 지름은 세로의 1/2. 괘는 길이가 지름의 1/2, 너비가 1/3, 효의 너비가 1/12, 효 사이와 끊어진 틈이 1/24,
 * 태극의 가장자리에서 괘까지가 1/4이다.
 */
const RED = [205, 46, 58]
const BLUE = [0, 71, 160]
const BLACK = [0, 0, 0]
const WHITE = [255, 255, 255]

/** 네 괘: 깃대 쪽 위(건), 바깥쪽 위(감), 깃대 쪽 아래(리), 바깥쪽 아래(곤). 태극에서 먼 효부터 이어졌으면 true */
const TRIGRAMS = [
  { x: -1, y: 1, bars: [true, true, true] },
  { x: 1, y: 1, bars: [false, true, false] },
  { x: -1, y: -1, bars: [true, false, true] },
  { x: 1, y: -1, bars: [false, false, false] },
]
/** 가운데에서 모서리로 가는 방향(가로 3, 세로 2의 대각선) */
const DIAGONAL = [3 / Math.hypot(3, 2), 2 / Math.hypot(3, 2)]

/** x = 깃대(-1.5)에서 바깥(1.5)으로, y = 아래(-1)에서 위(1)로. 태극의 지름이 1이다 */
export const colorAt = (x: number, y: number): readonly number[] => {
  const r = Math.hypot(x, y)
  if (r <= 0.5) {
    // 태극을 가르는 금은 깃대 쪽 위에서 바깥쪽 아래로 내려가는 대각선 위의 작은 원 둘로 이루어진다
    const u = x * DIAGONAL[0] - y * DIAGONAL[1]
    const v = x * DIAGONAL[1] + y * DIAGONAL[0]
    if (Math.hypot(u + 0.25, v) <= 0.25) return RED
    if (Math.hypot(u - 0.25, v) <= 0.25) return BLUE
    return v > 0 ? RED : BLUE
  }
  for (const t of TRIGRAMS) {
    const dx = DIAGONAL[0] * t.x
    const dy = DIAGONAL[1] * t.y
    /** 태극의 가장자리에서 괘까지 0.25, 거기서 잰 거리 */
    const out = x * dx + y * dy - 0.75
    const side = Math.abs(-x * dy + y * dx)
    if (out < 0 || out > 1 / 3 || side > 0.25) continue
    const bar = Math.floor(out / 0.125)
    if (out - bar * 0.125 > 1 / 12) return WHITE
    if (!t.bars[2 - bar] && side < 1 / 48) return WHITE
    return BLACK
  }
  return WHITE
}

/** 가로 width 화소의 그림(RGBA, 0행이 아래). 한 화소를 4 x 4로 나눠 평균한다 */
export const paintTaegukgi = (width: number) => {
  const height = Math.round((width * 2) / 3)
  const out = new Uint8Array(width * height * 4)
  const n = 4
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const sum = [0, 0, 0]
      for (let k = 0; k < n * n; k++) {
        const c = colorAt(((i + ((k % n) + 0.5) / n) / width) * 3 - 1.5, ((j + (Math.floor(k / n) + 0.5) / n) / height) * 2 - 1)
        for (let q = 0; q < 3; q++) sum[q] += c[q]
      }
      out.set([sum[0] / (n * n), sum[1] / (n * n), sum[2] / (n * n), 255], (j * width + i) * 4)
    }
  return { width, height, pixels: out }
}
