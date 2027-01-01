/**
 * scripts/make_trees.py가 담은 재료(잎 카드의 자리와 방향, 가지 마디의 자리와 굵기)를 정점으로 펼친다.
 * 삼각형을 그대로 받으면 열 배쯤 크다. three를 모르는 순수한 셈만 둔다.
 */

/** 잎 카드의 정점: 가로 셋(왼쪽, 잎맥, 오른쪽) x 세로 둘(밑, 끝) */
export const CARD_VERTS = 6
/** 잎 그림판의 한 변의 칸 수. scripts/kit/leaves.py의 GRID */
export const GRID = 4
/** 껍질 그림 한 장이 덮는 크기(m) */
export const BARK_SIZE = [0.8, 1.6] as const
const FLIP = 32

export interface Shape {
  pos: Float32Array
  /** 면의 앞(xyz)과, 잎이면 바람에 떠는 정도 / 가지면 0 */
  normal: Int8Array
  /** 그림의 세로 방향(xyz)과 뒤집힘(1, -1) */
  axis: Int8Array
  uv: Float32Array
  /** 하늘 보임, 임의 값(가지는 밑동의 어두움), 가지마다의 박자, 바람에 흔들리는 정도 */
  info: Uint8Array
  index: Uint32Array
}

type V3 = [number, number, number]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const mixed = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** 팔면체에 편 방향(-1~1 둘)을 되돌린다. y가 접힌 축이다 */
export const unfold = (u: number, v: number): V3 => {
  const y = 1 - Math.abs(u) - Math.abs(v)
  const x = y < 0 ? (1 - Math.abs(v)) * (u < 0 ? -1 : 1) : u
  const z = y < 0 ? (1 - Math.abs(u)) * (v < 0 ? -1 : 1) : v
  return unit([x, y, z])
}

const make = (verts: number, indices: number): Shape => ({
  pos: new Float32Array(verts * 3),
  normal: new Int8Array(verts * 4),
  axis: new Int8Array(verts * 4),
  uv: new Float32Array(verts * 2),
  info: new Uint8Array(verts * 4),
  index: new Uint32Array(indices),
})

/** 가지가 흔들리는 정도(0~1). 잎과 가지가 같은 식을 써야 붙은 자리가 벌어지지 않는다 */
export const swayOf = (x: number, y: number, z: number) => Math.min(1, Math.hypot(x, z) * 0.2 + Math.max(0, y - 2.4) * 0.03)

/** 잎맥을 따라 접힌 각. 어느 쪽에서 봐도 카드가 한 줄로 서지 않는다 */
const FOLD = 0.42

/**
 * 잎 카드. a = 가운데와 한 변(mm), b = 뻗은 쪽과 앞(팔면체), c = 칸, 하늘 보임, 임의 값, 박자.
 * 그림의 가장자리 한 화소 안쪽만 읽어 이웃 칸이 새지 않게 한다
 */
export const leafCards = (a: Int16Array, b: Int8Array, c: Uint8Array, from: number, n: number, cell: number): Shape => {
  const out = make(n * CARD_VERTS, n * 12)
  const inset = 1.5 / cell
  const [sin, cos] = [Math.sin(FOLD), Math.cos(FOLD)]
  for (let i = 0; i < n; i++) {
    const s = from + i
    const [px, py, pz, size] = [a[s * 4] / 1000, a[s * 4 + 1] / 1000, a[s * 4 + 2] / 1000, a[s * 4 + 3] / 1000]
    const U = unfold(b[s * 4] / 127, b[s * 4 + 1] / 127)
    const F = unfold(b[s * 4 + 2] / 127, b[s * 4 + 3] / 127)
    const N = unit([0, 1, 2].map((k) => F[k] - U[k] * dot(U, F)) as V3)
    const B = cross(U, N)
    const flip = c[s * 4] >= FLIP
    const id = c[s * 4] % FLIP
    for (let v = 0; v < CARD_VERTS; v++) {
      const x = (v % 3) - 1
      const y = v < 3 ? -0.5 : 0.5
      const o = i * CARD_VERTS + v
      const P = [0, 1, 2].map((k) => B[k] * x * 0.5 * cos + U[k] * y - N[k] * (Math.abs(x) * 0.5 - 0.25) * sin) as V3
      const p: V3 = [px + P[0] * size, py + P[1] * size, pz + P[2] * size]
      out.pos.set(p, o * 3)
      // 접힌 두 쪽은 앞이 서로 다르다. 잎맥에서는 둘의 가운데를 쓴다
      const f = unit([0, 1, 2].map((k) => N[k] * cos + B[k] * x * sin) as V3)
      for (let k = 0; k < 3; k++) {
        out.normal[o * 4 + k] = Math.round(f[k] * 127)
        out.axis[o * 4 + k] = Math.round(U[k] * 127)
      }
      out.normal[o * 4 + 3] = v < 3 ? 30 : 127
      out.axis[o * 4 + 3] = flip ? -127 : 127
      const u = Math.min(1 - inset, Math.max(inset, flip ? 0.5 - x * 0.5 : 0.5 + x * 0.5))
      const w = Math.min(1 - inset, Math.max(inset, 0.5 - y))
      out.uv[o * 2] = ((id % GRID) + u) / GRID
      out.uv[o * 2 + 1] = (Math.floor(id / GRID) + w) / GRID
      out.info.set([c[s * 4 + 1], c[s * 4 + 2], c[s * 4 + 3], Math.round(swayOf(px, py, pz) * 255)], o * 4)
    }
    const o = i * CARD_VERTS
    out.index.set(
      [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4].map((k) => k + o),
      i * 12,
    )
  }
  return out
}

interface Knot {
  p: V3
  r: number
  sky: number
  phase: number
}

/** 밑동에 고리를 더 넣어 뿌리가 땅으로 벌어지게 한다. 땅이 비탈이어도 뜨지 않게 25cm 묻는다 */
const withRoots = (k: Knot[]): Knot[] => {
  const [a, b] = k
  const at = (y: number): Knot => {
    const t = (y - a.p[1]) / Math.max(1e-3, b.p[1] - a.p[1])
    return { ...a, p: mixed(a.p, b.p, t), r: a.r + (b.r - a.r) * Math.min(1, Math.max(0, t)) }
  }
  return [-0.25, 0, 0.1, 0.24, 0.45, 0.8]
    .filter((y) => y < b.p[1] - 0.1)
    .map(at)
    .concat(k.slice(1))
}

/** 가지. a = 자리(mm)와 반지름(0.1mm), b = 첫 마디인지, 하늘 보임, 박자. sides(반지름) = 둘레를 몇 모로 나눌지 */
export const branches = (a: Int16Array, b: Uint8Array, from: number, n: number, sides: (r: number) => number): Shape => {
  const chains: Knot[][] = []
  for (let i = from; i < from + n; i++) {
    const knot: Knot = {
      p: [a[i * 4] / 1000, a[i * 4 + 1] / 1000, a[i * 4 + 2] / 1000],
      r: a[i * 4 + 3] / 10000,
      sky: b[i * 4 + 1],
      phase: b[i * 4 + 2],
    }
    if (b[i * 4]) chains.push([])
    chains[chains.length - 1].push(knot)
  }
  const plan = chains
    .filter((c) => c.length > 1)
    .map((c, i) => {
      const trunk = i === 0 && c[0].p[1] < 0.05 && c[0].r > 0.06
      return { knots: trunk ? withRoots(c) : c, trunk, m: sides(c[1].r) }
    })
  const out = make(
    plan.reduce((s, c) => s + c.knots.length * (c.m + 1), 0),
    plan.reduce((s, c) => s + (c.knots.length - 1) * c.m * 6, 0),
  )
  let v = 0
  let t = 0
  for (const { knots, trunk, m } of plan) {
    // 껍질 무늬가 이음매 없이 돌게 둘레를 그림 폭의 정수분의 일로 맞춘다
    const turns = Math.max(1, Math.round(((knots[Math.min(2, knots.length - 1)].r * 2 * Math.PI) / BARK_SIZE[0]) * 4)) / 4
    let side: V3 = [1, 0, 0]
    let along = (knots[0].p[0] * 3.7 + knots[0].p[2] * 5.3) % 1
    const base = v
    knots.forEach((k, j) => {
      const prev = knots[Math.max(0, j - 1)]
      const next = knots[Math.min(knots.length - 1, j + 1)]
      const d = unit([next.p[0] - prev.p[0], next.p[1] - prev.p[1], next.p[2] - prev.p[2]])
      if (j === 0 && Math.abs(dot(d, side)) > 0.9) side = [0, 0, 1]
      side = unit([side[0] - d[0] * dot(side, d), side[1] - d[1] * dot(side, d), side[2] - d[2] * dot(side, d)])
      const other = cross(d, side)
      if (j) along += Math.hypot(k.p[0] - prev.p[0], k.p[1] - prev.p[1], k.p[2] - prev.p[2]) / BARK_SIZE[1]
      const y = k.p[1]
      const flare = trunk ? Math.exp(-Math.max(0, y + 0.04) / 0.2) : 0
      for (let q = 0; q <= m; q++, v++) {
        const w = ((q % m) / m) * Math.PI * 2
        const o: V3 = [0, 1, 2].map((e) => side[e] * Math.cos(w) + other[e] * Math.sin(w)) as V3
        // 뿌리는 다섯 갈래쯤으로 고르지 않게 벌어지고, 굵은 줄기는 완전한 원이 아니다
        const lobes = 1 + 0.55 * Math.sin(w * 3 + 1.1) + 0.45 * Math.sin(w * 5 + 2.3)
        const uneven = k.r > 0.05 ? 1 + 0.045 * Math.sin(w * 2 + y * 1.7) + 0.03 * Math.sin(w * 3 - y * 3.1) : 1
        const r = k.r * uneven * (1 + flare * (0.42 + 0.3 * lobes))
        out.pos.set([k.p[0] + o[0] * r, k.p[1] + o[1] * r, k.p[2] + o[2] * r], v * 3)
        const nn = unit([o[0], o[1] + flare * 0.5, o[2]])
        for (let e = 0; e < 3; e++) {
          out.normal[v * 4 + e] = Math.round(nn[e] * 127)
          out.axis[v * 4 + e] = Math.round(d[e] * 127)
        }
        out.axis[v * 4 + 3] = 127
        out.uv[v * 2] = (q / m) * turns
        out.uv[v * 2 + 1] = 1 - along
        const foot = trunk ? 1 - 0.55 * Math.exp(-Math.max(0, y) / 0.12) : 1
        out.info.set([k.sky, Math.round(foot * 255), k.phase, Math.round(swayOf(...k.p) * 255)], v * 4)
      }
      if (j) {
        const row = base + (j - 1) * (m + 1)
        for (let q = 0; q < m; q++) {
          const s = row + q
          out.index.set([s, s + 1, s + m + 1, s + 1, s + m + 2, s + m + 1], t)
          t += 6
        }
      }
    })
  }
  return out
}
