/**
 * 간판 기록의 규약. scripts/signs/city_sign.py의 record()와 같은 값이어야 한다.
 * 기록은 u32 넷짜리 칸의 줄이다: 칸 0 = 색 넷과 수, 칸 1 = 긴 쪽을 여덟으로 나눈 칸마다 살필 글자의 처음과 끝, 그 뒤 = 도형과 글자.
 */
export const RECORD = {
  /** 정점에 적힌 자리는 이 칸 수의 배수다 */
  unit: 4,
  /** 좌표는 간판의 폭과 높이에 대한 비 -margin ~ 1 + margin을 16비트로 담는다 */
  margin: 0.25,
  /** 글자 한 칸의 화소, 칸이 덮는 크기(em), 거리장이 닿는 폭(화소) */
  cell: 48,
  em: 1.17,
  spread: 4,
} as const

/** 면의 종류(외벽 종류 자리의 값). 0은 기록이 없는 옛 면이다 */
export const SIGN = { band: 1, blade: 2, round: 3, window: 4, letters: 5, side: 6 } as const

/** 기록을 담는 배열 그림의 한 층(칸 수). 타일 하나가 이어진 층 몇 장을 쓴다 */
export const LAYER = { width: 256, height: 64 } as const
const TEXELS = LAYER.width * LAYER.height

/** 층을 이어진 묶음으로 빌려주고 돌려받는다. 자리가 없으면 -1을 준다(그 타일의 간판은 글자 없이 평균색으로 그려진다). */
export class LayerPool {
  private used: boolean[]

  constructor(count: number) {
    this.used = Array.from({ length: count }, () => false)
  }

  static needed(texels: number) {
    return Math.ceil(texels / TEXELS)
  }

  take(n: number) {
    for (let at = 0, run = 0; at < this.used.length; at++) {
      run = this.used[at] ? 0 : run + 1
      if (run < n) continue
      const first = at - n + 1
      this.used.fill(true, first, at + 1)
      return first
    }
    return -1
  }

  give(first: number, n: number) {
    this.used.fill(false, first, first + n)
  }

  get free() {
    return this.used.filter((u) => !u).length
  }
}

/** 층을 빼앗기는 타일은 기다리는 타일보다 이만큼(m) 넘게 멀어야 한다. 비슷한 거리끼리 빼앗으면 걸을 때마다 글자가 켜졌다 꺼진다 */
export const YIELD = 250

/** 층을 쥔 타일 가운데 내놓을 것을 먼 것부터 늘어놓는다. 기다리는 타일(away m)보다 훨씬 먼 것만 든다. */
export const givers = <T>(held: readonly { away: number; of: T }[], away: number): T[] =>
  held
    .filter((h) => h.away > away + YIELD)
    .sort((p, q) => q.away - p.away)
    .map((h) => h.of)
