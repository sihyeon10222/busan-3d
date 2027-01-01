/** 다가가서 바라보면 할 일이 뜨는 자리 하나. 벽에 걸린 긴 것(화이트보드, 창)은 가운데에서 양옆으로 half만큼 뻗는다 */
export interface Target {
  x: number
  y: number
  z: number
  /** 옆으로 뻗은 방향(단위 벡터의 x, z)과 반폭(m) */
  along?: [number, number]
  half?: number
  /** 이 거리(m, 바닥에서 잰 것)까지 다가가야 한다 */
  reach: number
  /** 시선과 이루는 각의 코사인이 이보다 커야 한다. -1이면 등지고 있어도 된다(승강기, 의자) */
  facing: number
  /** 벽에 가려도 고른다(제 몸이 벽 선분으로 적힌 것) */
  bare?: boolean
}

/** 등지고 있는 것은 마주 보는 것보다 이만큼 멀다고 친다 */
const TURNED = 6
/** 층이 다른 것을 거르는 높이 차이(m) */
const TALL = 2.2

/** 눈에서 가장 가까운 점까지의 x, z 차이. 긴 것은 끝에 서도 옆을 보는 셈이 되지 않게 가장 가까운 점으로 잰다 */
export const reachTo = (t: Target, eye: { x: number; z: number }): [number, number] => {
  const [dx, dz] = [t.x - eye.x, t.z - eye.z]
  if (!t.along || !t.half) return [dx, dz]
  const s = Math.min(t.half, Math.max(-t.half, -(dx * t.along[0] + dz * t.along[1])))
  return [dx + t.along[0] * s, dz + t.along[1] * s]
}

/** 눈에서 본 점수. 낮을수록 먼저다. 닿지 않거나 등졌으면 null */
export const scoreOf = (t: Target, eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }): number | null => {
  if (Math.abs(t.y - eye.y) > TALL) return null
  const [dx, dz] = reachTo(t, eye)
  const flat = Math.hypot(dx, dz)
  if (flat > t.reach) return null
  const dy = t.y - eye.y
  const far = Math.hypot(flat, dy) || 1e-6
  const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / far
  if (cos < t.facing) return null
  return Math.max(0.2, flat) * (1 + (TURNED * (1 - cos)) / 2)
}

/** 가장 가깝고 가장 똑바로 보는 것. live가 거르는 것(지금은 할 일이 없는 것)은 건너뛴다 */
export const pickTarget = <T extends Target>(
  targets: Iterable<T>,
  eye: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  live: (t: T) => boolean = () => true,
): T | null => {
  let best: T | null = null
  let low = Infinity
  for (const t of targets) {
    const s = scoreOf(t, eye, dir)
    if (s === null || s >= low || !live(t)) continue
    best = t
    low = s
  }
  return best
}
