import type { Point } from '../../../shared/lib/feature'

/** 물소리가 오는 쪽. 자리는 가장 가까운 물가(물 위에 있으면 그 방향으로 2m) */
export interface Shore extends Point {
  /** 물가까지의 거리(m). 물 위면 0 */
  far: number
  /** 물이 둘러싼 정도. 0 = 한쪽에만, 1 = 사방에 */
  open: number
}

const WAYS = 24
/** 찾는 거리(m)의 첫 값과 끝, 한 번에 늘리는 비 */
const FIRST = 2
const LAST = 700
const GROW = 1.3
/** 가장 가까운 물보다 이 배까지 먼 물도 방향에 보탠다. 가장 가까운 한 방향만 보면 걸음마다 방향이 튄다 */
const REACH = 1.6

const unit = Array.from({ length: WAYS }, (_, k) => [Math.cos((k * 2 * Math.PI) / WAYS), Math.sin((k * 2 * Math.PI) / WAYS)])

/**
 * 가장 가까운 물가와 그 방향. 둘레로 나가며 처음 젖은 자리들을 찾아, 가까울수록 무겁게 방향을 평균한다.
 * 갑판이나 방파제처럼 물이 사방이나 양쪽에 있으면 평균이 0에 가까워진다. 그때는 open으로 알리고, 방향은 앞의 것(prev)을 지켜 흔들리지 않게 한다.
 */
export const nearestShore = (wet: (x: number, z: number) => boolean, x: number, z: number, prev?: { x: number; z: number }): Shore => {
  const far = new Array<number>(WAYS).fill(Infinity)
  let nearest = Infinity
  let before = 0
  for (let r = FIRST; r <= LAST && before <= nearest * REACH; before = r, r *= GROW)
    for (let k = 0; k < WAYS; k++) {
      const [ux, uz] = unit[k]
      if (far[k] < Infinity || !wet(x + ux * r, z + uz * r)) continue
      let [dry, hit] = [before, r]
      for (let i = 0; i < 4; i++) {
        const mid = (dry + hit) / 2
        if (wet(x + ux * mid, z + uz * mid)) hit = mid
        else dry = mid
      }
      nearest = Math.min(nearest, (far[k] = hit))
    }
  if (nearest === Infinity) return { x, y: 0, z: z + 1e3, far: 1e3, open: 0 }
  let sx = 0
  let sz = 0
  let sum = 0
  for (let k = 0; k < WAYS; k++) {
    const w = Math.max(0, REACH - far[k] / nearest)
    sx += unit[k][0] * w
    sz += unit[k][1] * w
    sum += w
  }
  // 곧은 물가에서 평균의 길이는 0.85쯤이다. 그보다 짧은 만큼이 둘러싸인 것이다
  const open = Math.min(1, Math.max(0, 1 - Math.hypot(sx, sz) / sum / 0.8))
  let dx = sx / sum
  let dz = sz / sum
  if (prev) {
    const n = Math.hypot(prev.x - x, prev.z - z) || 1
    dx += ((prev.x - x) / n) * 0.15 * open
    dz += ((prev.z - z) / n) * 0.15 * open
  }
  const n = Math.hypot(dx, dz)
  const [ux, uz] = n > 1e-6 ? [dx / n, dz / n] : [1, 0]
  const here = wet(x, z)
  const d = here ? FIRST : nearest
  return { x: x + ux * d, y: 0, z: z + uz * d, far: here ? 0 : nearest, open }
}
