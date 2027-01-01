/** 한 구간에 담는 값의 수: 시작 자리 3, 차로를 따라 잰 시작 거리, 끝 자리 3, 끝 거리, 차 사이의 간격, 차로의 난수 */
export const SEGMENT = 10
/** 묶음의 크기(m). 화면 밖의 묶음은 그리지 않는다 */
export const BLOCK = 3000

/** 이보다 느린 길(m/s)은 골목이라 차가 드물다 */
const SLOWEST = 9.5
/** 구간의 가장 긴 길이(m)와, 이만큼(라디안) 꺾이면 구간을 나눈다 */
const LONGEST = 90
const BEND = 0.12

export interface Lanes {
  /** 차로의 점 (x, y, z)와 그 자리의 속도(m/s) */
  pts: ArrayLike<number>
  speed: ArrayLike<number>
  /** 차로마다의 점 수와 차 사이의 간격(m) */
  count: ArrayLike<number>
  gap: ArrayLike<number>
}

export interface SegmentBlock {
  x: number
  z: number
  data: Float32Array
  count: number
  low: number
  high: number
}

/**
 * 큰길의 차로를 곧은 구간으로 줄여 3km 묶음으로 나눈다. 4m마다의 점 78만 개를 그대로 그리면 너무 많다.
 * 이웃한 두 구간은 끝점을 함께 써서 빛줄기가 끊기지 않는다.
 */
export const laneSegments = (lanes: Lanes): SegmentBlock[] => {
  const { pts, speed, count, gap } = lanes
  const bins = new Map<string, { x: number; z: number; list: number[]; low: number; high: number }>()
  let first = 0
  for (let k = 0; k < count.length; k++) {
    const n = count[k]
    let sum = 0
    for (let i = 0; i < n; i++) sum += speed[first + i]
    if (n > 1 && sum / n >= SLOWEST) {
      const at = (i: number, c: number) => pts[(first + i) * 3 + c]
      const salt = (Math.sin(k * 12.9898) * 43758.5453) % 1
      let from = 0
      let along = 0
      let start = 0
      let heading = NaN
      const close = (to: number) => {
        const x = Math.floor(at(from, 0) / BLOCK) * BLOCK
        const z = Math.floor(at(from, 2) / BLOCK) * BLOCK
        const key = `${x},${z}`
        let b = bins.get(key)
        if (!b) bins.set(key, (b = { x, z, list: [], low: Infinity, high: -Infinity }))
        b.list.push(at(from, 0) - x, at(from, 1), at(from, 2) - z, start, at(to, 0) - x, at(to, 1), at(to, 2) - z, along, gap[k], Math.abs(salt))
        b.low = Math.min(b.low, at(from, 1), at(to, 1))
        b.high = Math.max(b.high, at(from, 1), at(to, 1))
        from = to
        start = along
        heading = NaN
      }
      for (let i = 1; i < n; i++) {
        const dx = at(i, 0) - at(i - 1, 0)
        const dz = at(i, 2) - at(i - 1, 2)
        const step = Math.hypot(dx, dz)
        if (step > 1e-3) {
          const now = Math.atan2(dz, dx)
          if (Number.isNaN(heading)) heading = now
          else if (Math.abs(Math.atan2(Math.sin(now - heading), Math.cos(now - heading))) > BEND && i - 1 > from) {
            close(i - 1)
            heading = now
          }
          along += step
        }
        if (along - start >= LONGEST && i < n - 1) close(i)
      }
      if (from < n - 1) close(n - 1)
    }
    first += n
  }
  return [...bins.values()].map((b) => ({ x: b.x, z: b.z, data: new Float32Array(b.list), count: b.list.length / SEGMENT, low: b.low, high: b.high }))
}
