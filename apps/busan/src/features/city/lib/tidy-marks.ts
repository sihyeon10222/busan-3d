import type { Container } from '../../../shared/lib/container'
import { heightOn } from '../../../shared/lib/height-on'
import { tilePace, type Pace } from '../../../shared/lib/pace'
import { SPAN } from './tile-geometry'

/** 끄려면 false(주소의 ground=rawmark). 타일을 받기 전에 정한다 */
export const tidying = { on: true }
/** 쉴 때가 되었는지 보는 간격(색인의 수. 3의 배수) */
const BATCH = 3072
/** 도로 정점의 종류(road-material.ts): 흰 선 */
const WHITE = 5
/** 바닥 그림 가운데 노면 화살표와 글자의 번호(scripts/tiles/decal_kinds.py) */
const PAINT_FROM = 13

/** 흰 선 하나(이어진 삼각형 묶음)의 가운데, 긴 쪽 방향, 반길이와 반너비(m) */
export interface Mark {
  x: number
  z: number
  ux: number
  uz: number
  long: number
  wide: number
}
/** 횡단보도의 칠 하나인지. 차로선(폭 0.15m)과 정지선(길다)은 아니다 */
export const isStripe = (m: Mark) => m.long > 1.2 && m.long < 3.6 && m.wide > 0.16 && m.wide < 0.5
/** 정지선 */
const isStop = (m: Mark) => m.long >= 3.6 && m.wide > 0.1 && m.wide < 0.4

/** 두 네모가 겹치는지(분리축). slack(m)만큼 닿는 것은 봐준다 */
export const overlaps = (a: Mark, b: Mark, slack = 0.1) => {
  const [dx, dz] = [b.x - a.x, b.z - a.z]
  const across = Math.abs(a.ux * b.uz - a.uz * b.ux)
  const along = Math.abs(a.ux * b.ux + a.uz * b.uz)
  return (
    Math.abs(dx * a.ux + dz * a.uz) < a.long + b.long * along + b.wide * across - slack &&
    Math.abs(dz * a.ux - dx * a.uz) < a.wide + b.long * across + b.wide * along - slack &&
    Math.abs(dx * b.ux + dz * b.uz) < b.long + a.long * along + a.wide * across - slack &&
    Math.abs(dz * b.ux - dx * b.uz) < b.wide + a.long * across + a.wide * along - slack
  )
}

/** 먼저 놓인 횡단보도를 남기고, 다른 방향으로 그 위에 겹친 칠과 정지선을 고른다 */
export const tangled = (marks: Mark[]): Set<number> => {
  const out = new Set<number>()
  const cells = new Map<number, number[]>()
  const key = (x: number, z: number) => Math.floor(x / 6) * 4096 + Math.floor(z / 6)
  marks.forEach((m, i) => {
    if (!isStripe(m)) return
    for (const j of [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => cells.get(key(m.x + a * 6, m.z + b * 6)) ?? []))) {
      const o = marks[j]
      if (!out.has(j) && Math.abs(m.ux * o.uz - m.uz * o.ux) > 0.12 && overlaps(m, o)) {
        out.add(i)
        break
      }
    }
    const k = key(m.x, m.z)
    const list = cells.get(k)
    if (list) list.push(i)
    else cells.set(k, [i])
  })
  marks.forEach((m, i) => {
    if (!isStop(m)) return
    for (let s = -m.long; s <= m.long; s += 1.5)
      for (const j of cells.get(key(m.x + m.ux * s, m.z + m.uz * s)) ?? []) if (!out.has(j) && overlaps(m, marks[j])) out.add(i)
  })
  return out
}

/**
 * 교차로에서 겹친 노면 표시를 걷어 낸다. 갈래마다 따로 그은 횡단보도가 좁은 모퉁이에서 포개지고 그 위에 진행 화살표까지 얹혀 조각난 흰 그림이 된다.
 * 형상을 고치지 않고 색인만 접어(넓이 0) 감춘다. 받은 직후 한 번 부른다.
 * 타일 하나에 30ms 안팎이라 프레임마다 조금씩 나눠 한다.
 */
export const tidyMarks = async (c: Container, pace = tilePace) => {
  const pos = c.data.r_pos as Uint16Array | undefined
  const idx = c.data.r_idx as Uint16Array | Uint32Array | undefined
  if (!tidying.on || !pos || !idx) return 0
  const tris: number[] = []
  const root = new Map<number, number>()
  const find = (v: number): number => {
    let r = v
    while (root.get(r) !== r) r = root.get(r)!
    while (root.get(v) !== r) {
      const next = root.get(v)!
      root.set(v, r)
      v = next
    }
    return r
  }
  // 같은 자리의 꼭짓점은 종류와 색이 달라 나뉘어 있을 수 있다. 자리로 묶는다
  const at = new Map<number, number>()
  const spot = (v: number) => {
    const k = pos[v * 4] * 65536 + pos[v * 4 + 2]
    const old = at.get(k)
    if (old !== undefined) return old
    at.set(k, v)
    root.set(v, v)
    return v
  }
  const corner: number[] = []
  for (let t = 0; t < idx.length; t += 3) {
    if (t % BATCH === 0 && pace.spent) await pace.rest()
    if ((pos[idx[t] * 4 + 3] & 15) !== WHITE) continue
    const [a, b, d] = [spot(idx[t]), spot(idx[t + 1]), spot(idx[t + 2])]
    root.set(find(b), find(a))
    root.set(find(d), find(a))
    tris.push(t)
    corner.push(a, b, d)
  }
  const groups = new Map<number, { tris: number[]; points: Set<number> }>()
  tris.forEach((t, i) => {
    const r = find(corner[i * 3])
    let g = groups.get(r)
    if (!g) groups.set(r, (g = { tris: [], points: new Set() }))
    g.tris.push(t)
    for (let k = 0; k < 3; k++) g.points.add(corner[i * 3 + k])
  })
  if (pace.spent) await pace.rest()
  const scale = SPAN / 65535
  const list = [...groups.values()]
  const marks = list.map(({ points }): Mark => {
    const p = [...points].map((v) => [pos[v * 4] * scale, pos[v * 4 + 2] * scale])
    // 가장 긴 변의 방향이 곧 긴 쪽이다
    let best = 0
    let [ux, uz] = [1, 0]
    for (let i = 0; i < p.length && i < 12; i++)
      for (let j = i + 1; j < p.length && j < 12; j++) {
        const [dx, dz] = [p[j][0] - p[i][0], p[j][1] - p[i][1]]
        const d = Math.hypot(dx, dz)
        if (d > best) [best, ux, uz] = [d, dx / d, dz / d]
      }
    // 네모의 대각선이 잡히므로, 네 점이면 한 점에서 나가는 둘째로 긴 거리(긴 변)를 쓴다
    if (p.length === 4) {
      const d = p.slice(1).map((q) => [q[0] - p[0][0], q[1] - p[0][1]])
      const s = d.map((v) => Math.hypot(v[0], v[1]))
      const mid = [0, 1, 2].sort((a, b) => s[a] - s[b])[1]
      if (s[mid] > 0) [ux, uz] = [d[mid][0] / s[mid], d[mid][1] / s[mid]]
    }
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const [x, z] of p) {
      const [a, b] = [x * ux + z * uz, z * ux - x * uz]
      a0 = Math.min(a0, a)
      a1 = Math.max(a1, a)
      b0 = Math.min(b0, b)
      b1 = Math.max(b1, b)
    }
    const [m, n] = [(a0 + a1) / 2, (b0 + b1) / 2]
    return { x: m * ux - n * uz, z: m * uz + n * ux, ux, uz, long: (a1 - a0) / 2, wide: (b1 - b0) / 2 }
  })
  if (pace.spent) await pace.rest()
  const drop = tangled(marks)
  for (const i of drop) for (const t of list[i].tris) idx[t + 1] = idx[t + 2] = idx[t]
  const seated = list.map((_, i) => i).filter((i) => !drop.has(i) && (isStripe(marks[i]) || isStop(marks[i])))
  const floating = await raiseBuried(
    pace,
    pos,
    idx,
    seated.map((i) => [...list[i].points]),
    seated.map((i) => marks[i]),
  )
  for (const n of floating) {
    drop.add(seated[n])
    for (const t of list[seated[n]].tris) idx[t + 1] = idx[t + 2] = idx[t]
  }
  const hidden = tidyArrows(
    c,
    marks.filter((m, i) => isStripe(m) && !drop.has(i)),
  )
  return drop.size + hidden
}

/** 노면에 묻힌 만큼 올려 주는 높이의 한도(m)와, 같은 길의 면으로 볼 높이 차(m) */
const RAISE = 0.25
const SAME = 0.6
/** 노면에서 이만큼(m) 넘게 떠 있는 칠은 감춘다. 높이가 다른 두 길이 만나는 모퉁이에서 정지선의 한 끝이 비탈의 높이를 따라 차 허리까지 뜬다 */
export const FLOAT = { from: 0.15, to: 4 } as const

/** 칠의 높이 own과 그 자리의 노면 높이들로 본 떠 있는 높이(m). 노면을 찾지 못했으면 0이다 */
export const floatOver = (own: number, grounds: readonly number[]) => {
  if (!grounds.length) return 0
  const near = grounds.reduce((a, b) => (Math.abs(b - own) < Math.abs(a - own) ? b : a))
  const up = own - near
  return up > FLOAT.from && up < FLOAT.to ? up : 0
}
const GRID = 8
/** 노면과 견주는 자리(반길이에 대한 비). 두 끝은 뜬 칠을 찾는 데만 쓴다 */
const PLACES = [-0.9, -0.5, 0, 0.5, 0.9]

/**
 * 길이 볼록한 자리에서 칠의 가운데가 노면 밑으로 들어가 토막으로 보이는 것을 막는다. 칠은 네 꼭짓점만 노면에 맞춰져 있다.
 * 가운데 줄의 점들에서 노면까지 모자란 만큼 칠을 통째로 올린다. 떠 있는 칠의 번호를 돌려준다.
 */
const raiseBuried = async (pace: Pace, pos: Uint16Array, idx: ArrayLike<number>, points: number[][], marks: Mark[]) => {
  const scale = SPAN / 65535
  const key = (x: number, z: number) => Math.floor(x / GRID) * 4096 + Math.floor(z / GRID)
  const samples = marks.map((m) => PLACES.map((t) => [m.x + m.ux * m.long * t, m.z + m.uz * m.long * t]))
  const wanted = new Map<number, number[]>()
  for (const s of samples) for (const [x, z] of s) wanted.set(key(x, z), [])
  const at = (v: number) => [pos[v * 4] * scale, pos[v * 4 + 1] * scale, pos[v * 4 + 2] * scale]
  for (let t = 0; t < idx.length; t += 3) {
    if (t % BATCH === 0 && pace.spent) await pace.rest()
    if ((pos[idx[t] * 4 + 3] & 15) > 1) continue
    const xs = [0, 1, 2].map((k) => pos[idx[t + k] * 4] * scale)
    const zs = [0, 1, 2].map((k) => pos[idx[t + k] * 4 + 2] * scale)
    for (let i = Math.floor(Math.min(...xs) / GRID); i <= Math.floor(Math.max(...xs) / GRID); i++)
      for (let j = Math.floor(Math.min(...zs) / GRID); j <= Math.floor(Math.max(...zs) / GRID); j++) wanted.get(i * 4096 + j)?.push(t)
  }
  // 겹친 꼭짓점(자리는 같고 법선이 다른 것)까지 함께 올린다
  const twins = new Map<number, number[]>()
  const own = new Set(points.flat().map((v) => pos[v * 4] * 65536 + pos[v * 4 + 2]))
  for (let v = 0; v < pos.length / 4; v++) {
    if (v % BATCH === 0 && pace.spent) await pace.rest()
    const k = pos[v * 4] * 65536 + pos[v * 4 + 2]
    if ((pos[v * 4 + 3] & 15) !== WHITE || !own.has(k)) continue
    const list = twins.get(k)
    if (list) list.push(v)
    else twins.set(k, [v])
  }
  const floating: number[] = []
  for (const [n, m] of marks.entries()) {
    if (n % 32 === 0 && pace.spent) await pace.rest()
    const p = points[n].map(at)
    // 칠의 높이는 긴 쪽으로 곧게 변한다. 두 끝의 평균 높이로 잇는다
    const along = p.map((q) => (q[0] - m.x) * m.ux + (q[2] - m.z) * m.uz)
    const mean = (f: (a: number) => boolean) => {
      const s = p.filter((_, i) => f(along[i]))
      return s.length ? s.reduce((h, q) => h + q[1], 0) / s.length : null
    }
    const [low, high] = [mean((a) => a < 0), mean((a) => a >= 0)]
    if (low === null || high === null) continue
    let short = 0
    let over = 0
    samples[n].forEach(([x, z], i) => {
      const own = low + (high - low) * (0.5 + PLACES[i] * 0.5)
      const grounds: number[] = []
      for (const t of wanted.get(key(x, z)) ?? []) {
        const h = heightOn(at(idx[t]), at(idx[t + 1]), at(idx[t + 2]), x, z)
        if (h === null) continue
        grounds.push(h)
        if (Math.abs(PLACES[i]) < 0.6 && Math.abs(h - own) < SAME) short = Math.max(short, h - own)
      }
      over = Math.max(over, floatOver(own, grounds))
    })
    if (over) {
      floating.push(n)
      continue
    }
    if (short < 0.005) continue
    const up = Math.round(Math.min(RAISE, short + 0.01) / scale)
    for (const v of points[n]) for (const w of twins.get(pos[v * 4] * 65536 + pos[v * 4 + 2]) ?? []) pos[w * 4 + 1] = Math.min(65535, pos[w * 4 + 1] + up)
  }
  return floating
}

/** 횡단보도에 걸친 화살표와 글자를 크기 0으로 접는다 */
const tidyArrows = (c: Container, stripes: Mark[]) => {
  const p = c.data.m_pos as Uint16Array | undefined
  const rs = c.data.m_rs as Uint16Array | undefined
  if (!p || !rs || !stripes.length) return 0
  const scale = SPAN / 65535
  let n = 0
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] < PAINT_FROM) continue
    const yaw = (rs[i] / 65535) * 2 * Math.PI
    const own: Mark = { x: p[i] * scale, z: p[i + 2] * scale, ux: Math.cos(yaw), uz: -Math.sin(yaw), long: 2.6, wide: 0.5 }
    if (!stripes.some((s) => Math.abs(s.x - own.x) < 6 && Math.abs(s.z - own.z) < 6 && overlaps(own, s))) continue
    rs[i + 1] = 0
    n++
  }
  return n
}
