/** 땅을 덮는 식생을 뿌리는 순수한 계산. 같은 칸은 언제 다시 만들어도 같은 자리에 같은 것이 난다. */
export interface MixItem {
  proto: number
  weight: number
  scale: [number, number]
  color: [number, number, number]
}
export interface Mix {
  per_m2: number
  items: MixItem[]
}
/** 1m 격자. 원점은 남서쪽 모서리(동, 북), 0행이 남쪽 끝 */
export interface DensityMap {
  origin: [number, number]
  size: [number, number]
  mixes: Mix[]
  mix: Uint8Array
  amount: Uint8Array
  height(i: number, j: number): number
}
export interface Sprout {
  proto: number
  /** 동, 북, 높이 */
  x: number
  y: number
  z: number
  yaw: number
  scale: number
  color: [number, number, number]
}

/** 정수 둘과 소금으로 0~1 난수를 이어 뽑는다(mulberry32). */
export const seeded = (i: number, j: number, salt: number) => {
  let a = (Math.imul(i + 70001, 73856093) ^ Math.imul(j + 90001, 19349663) ^ Math.imul(salt + 1, 83492791)) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 칸 (i, j)에 날 것들. */
export const sproutsAt = (m: DensityMap, i: number, j: number, out: Sprout[]) => {
  const k = j * m.size[0] + i
  if (i < 0 || j < 0 || i >= m.size[0] || j >= m.size[1] || !m.mix[k]) return
  const mix = m.mixes[m.mix[k] - 1]
  const x0 = m.origin[0] + i
  const y0 = m.origin[1] + j
  const r = seeded(x0, y0, m.mix[k])
  const want = (mix.per_m2 * m.amount[k]) / 255
  const n = Math.floor(want) + (r() < want % 1 ? 1 : 0)
  const total = mix.items.reduce((s, q) => s + q.weight, 0)
  // 높이는 칸 가운데의 값이라 이웃 칸과 이어 비탈에서 뜨거나 묻히지 않게 한다
  const near = (a: number, b: number) => {
    const p = Math.min(m.size[0] - 1, Math.max(0, a))
    const q = Math.min(m.size[1] - 1, Math.max(0, b))
    return m.mix[q * m.size[0] + p] ? m.height(p, q) : m.height(i, j)
  }
  for (let s = 0; s < n; s++) {
    let w = r() * total
    const q = mix.items.find((t) => (w -= t.weight) < 0) ?? mix.items[0]
    const [u, v] = [r(), r()]
    const [a, b] = [u - 0.5, v - 0.5]
    const [ia, jb] = [i + Math.sign(a), j + Math.sign(b)]
    const [fa, fb] = [Math.abs(a), Math.abs(b)]
    const z = (near(i, j) * (1 - fa) + near(ia, j) * fa) * (1 - fb) + (near(i, jb) * (1 - fa) + near(ia, jb) * fa) * fb
    out.push({ proto: q.proto, x: x0 + u, y: y0 + v, z, yaw: r() * Math.PI * 2, scale: q.scale[0] + (q.scale[1] - q.scale[0]) * r(), color: q.color })
  }
}
