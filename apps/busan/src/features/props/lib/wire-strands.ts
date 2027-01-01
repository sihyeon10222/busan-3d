/** 전봇대 사이의 경간 하나, 또는 전봇대에서 건물로 들어가는 인입선 하나. 자리는 타일 안의 three 좌표(m) */
export interface Span {
  a: [number, number, number]
  b: [number, number, number]
  /** 가운데가 처지는 깊이(m) */
  sag: number
  /** 통신선 가닥 수 */
  comm: number
  /** 꼭대기에 고압선 세 줄이 있는지 */
  high: boolean
  seed: number
  drop: boolean
}

/** 가닥 하나가 쓰는 값의 수: 한쪽 끝 xyz, 반지름, 다른 끝 xyz, 처짐 */
export const STRAND = 8

/** 씨앗마다 늘 같은 0~1 난수열 */
const series = (seed: number) => {
  let s = (seed * 2654435761) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 경간 하나를 가닥으로 펼친다. 사진의 전주는 위에서부터 고압선 세 줄(완금), 중성선, 저압선, 그 아래 통신선 다발을 싣는다.
 * 통신선은 가늘고 많고 제각기 처진다. level 2 = 모두, 1 = 굵은 줄만(고압선과 다발을 대신하는 두 줄, 인입선 없음).
 * out에 가닥마다 STRAND개의 값을 덧붙이고 가닥 수를 돌려준다.
 */
export const strandsOf = (s: Span, level: number, out: number[]) => {
  const dx = s.b[0] - s.a[0]
  const dz = s.b[2] - s.a[2]
  const flat = Math.hypot(dx, dz) || 1
  // 경간에 수직인 수평 방향(완금이 뻗는 쪽)
  const nx = -dz / flat
  const nz = dx / flat
  const next = series(s.seed + Math.round(s.a[0] * 7 + s.a[2] * 13))
  let n = 0
  const add = (side: number, down: number, sag: number, radius: number) => {
    out.push(s.a[0] + nx * side, s.a[1] - down, s.a[2] + nz * side, radius, s.b[0] + nx * side, s.b[1] - down, s.b[2] + nz * side, sag)
    n++
  }
  if (s.drop) {
    if (level < 2) return 0
    add(0, 0, s.sag, 0.006)
    if (next() < 0.5) add(0.05, 0.14, s.sag * 1.25, 0.005)
    return n
  }
  if (s.high) for (const side of [-0.55, 0.08, 0.62]) add(side, 0, s.sag, 0.0065)
  if (level < 2) {
    add(0.1, 1.6, s.sag * 1.6, 0.02)
    add(-0.1, 2.5, s.sag * 1.9, 0.018)
    return n
  }
  add(0, 0.95, s.sag * 1.1, 0.006)
  add(0.1, 1.55, s.sag * 1.3, 0.013)
  for (let i = 0; i < s.comm; i++) add((next() - 0.5) * 0.24, 2.3 + next() * 0.55, s.sag * (1.5 + next()), 0.007 + next() * 0.008)
  add(0, 2.62, s.sag * 1.9, 0.019)
  return n
}
