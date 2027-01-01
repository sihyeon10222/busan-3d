/** 곤돌라가 매달려 도는 줄 하나. export_spots.py의 머리말 ropes */
export interface Rope {
  /** three x, y, z를 이어 붙인 점 */
  pts: number[]
  /** 곤돌라 사이의 거리와 첫 곤돌라의 자리(m) */
  gap: number
  first: number
  /** 제곱근 부호의 색(0~255) */
  colors: number[][]
}

/** 줄을 따라 잰 거리로 자리를 찾는다. */
export class RopeLine {
  readonly length: number
  readonly count: number
  private s: number[] = [0]

  constructor(readonly rope: Rope) {
    const p = rope.pts
    for (let i = 3; i < p.length; i += 3) this.s.push(this.s.at(-1)! + Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2], p[i + 2] - p[i - 1]))
    this.length = this.s.at(-1)!
    // 간격이 줄의 길이를 고르게 나누어야 한 바퀴 돌아 이어지는 자리가 벌어지거나 겹치지 않는다
    this.count = Math.max(1, Math.round(this.length / rope.gap))
  }

  /** travelled(m)만큼 돈 뒤 i번째 곤돌라의 x, y, z, 방위(three의 세로축 회전)를 out[o..o+3]에 적는다 */
  place(i: number, travelled: number, out: Float32Array | number[], o = 0) {
    const at = (((this.rope.first + (i * this.length) / this.count + travelled) % this.length) + this.length) % this.length
    let k = 1
    while (k < this.s.length - 1 && this.s[k] < at) k++
    const p = this.rope.pts
    const a = (k - 1) * 3
    const t = (at - this.s[k - 1]) / Math.max(1e-6, this.s[k] - this.s[k - 1])
    for (let j = 0; j < 3; j++) out[o + j] = p[a + j] + (p[a + 3 + j] - p[a + j]) * t
    out[o + 3] = Math.atan2(-(p[a + 5] - p[a + 2]), p[a + 3] - p[a])
  }
}
