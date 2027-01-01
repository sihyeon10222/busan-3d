import { Vector3 } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { WarpPath } from './warp-path'

const from = { position: new Vector3(0, 2, 0), yaw: 3, pitch: 0 }
const to = { position: new Vector3(3000, 12, -400), yaw: -3, pitch: 0.1 }

describe('순간 이동의 길', () => {
  it('꼭 목적지의 자세로 끝난다', () => {
    const w = new WarpPath(from, to, () => 0)
    let cuts = 0
    let last = w.advance(0)
    for (let i = 0; i < 1000 && !w.done; i++) {
      last = w.advance(1 / 60)
      cuts += Number(last.cut)
    }
    expect(w.done).toBe(true)
    expect(last.position.distanceTo(to.position)).toBeLessThan(1e-6)
    expect([last.yaw, last.pitch]).toEqual([to.yaw, to.pitch])
    expect(cuts).toBe(6)
    expect(w.seconds).toBeLessThan(6)
  })
  it('하늘에서 미끄러질 때 튀지 않고, 천장을 넘지 않는다', () => {
    const w = new WarpPath(from, to, (x) => x * 0.1, 900)
    let y = 0
    for (let k = 0; k <= 1; k += 0.005) y = Math.max(y, w.poseAt(k).position.y)
    expect(y).toBe(900)
  })
  it('높이 떠 있으면 낮은 장면을 건너뛴다', () => {
    const high = { ...from, position: new Vector3(0, 500, 0) }
    expect(new WarpPath(high, to, () => 0).seconds).toBeLessThan(new WarpPath(from, to, () => 0).seconds)
  })
})
