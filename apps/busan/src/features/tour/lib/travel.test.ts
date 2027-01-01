import { Vector3 } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { fromQuaternion, toQuaternion, turn, type Pose } from './pose'
import { Travel } from './travel'

const pose = (x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, hfov = 60): Pose => ({ position: new Vector3(x, y, z), yaw, pitch, roll, hfov })
const flat = () => 0
/** 가운데에 높이 600m 산이 있는 땅 */
const hill = (x: number) => 600 * Math.exp(-(((x - 3000) / 600) ** 2))

describe('장소 사이의 호', () => {
  it('두 끝에서 자세가 꼭 맞는다', () => {
    const a = pose(0, 400, 0, 1, -0.2, 0, 60)
    const b = pose(5000, 3, 2000, -2, 0.05, 0.004, 21)
    const t = new Travel(a, b, { groundAt: flat })
    const s = t.poseAt(0)
    const e = t.poseAt(1)
    expect(s.position.distanceTo(a.position)).toBeLessThan(0.01)
    expect(e.position.distanceTo(b.position)).toBeLessThan(0.01)
    expect(Math.abs(turn(e.yaw, b.yaw))).toBeLessThan(1e-6)
    expect(e.pitch).toBeCloseTo(b.pitch)
    expect(e.roll).toBeCloseTo(b.roll)
    expect(e.hfov).toBeCloseTo(21)
    expect(t.seconds).toBeGreaterThanOrEqual(1.6)
    expect(t.seconds).toBeLessThanOrEqual(3)
  })

  it('산을 뚫지 않는다', () => {
    const t = new Travel(pose(0, 5, 0), pose(6000, 5, 0), { groundAt: hill })
    for (let k = 0; k <= 1; k += 0.01) {
      const p = t.poseAt(k).position
      expect(p.y).toBeGreaterThan(hill(p.x))
    }
  })

  it('골목에서 옆 골목으로 갈 때 사이의 건물을 넘는다', () => {
    /** 동 10~90m에 높이 40m 건물이 선 길 */
    const roofAt = (x: number) => (x > 10 && x < 90 ? 40 : 0)
    const t = new Travel(pose(0, 1.6, 0), pose(100, 1.6, 0), { groundAt: flat, roofAt })
    for (let k = 0; k <= 1; k += 0.01) {
      const p = t.poseAt(k).position
      if (roofAt(p.x)) expect(p.y).toBeGreaterThan(40)
    }
    expect(t.apex).toBeGreaterThan(40)
    expect(t.poseAt(1).position.y).toBeCloseTo(1.6)
  })

  it('트인 길에서는 건물이 있어도 낮게 간다', () => {
    const t = new Travel(pose(0, 1.6, 0), pose(60, 1.6, 0), { groundAt: flat, roofAt: (_x, z) => (Math.abs(z) > 6 ? 40 : 0) })
    expect(t.apex).toBeLessThan(20)
  })

  it('멀리 있는 목표를 가는 내내 화면에 둔다', () => {
    const b = pose(0, 3, -4000, 0, 0.02)
    const focus = new Vector3(0, 20, -4600)
    const t = new Travel(pose(0, 300, 3000, 0.9, -0.1), b, { groundAt: flat, focus })
    for (let k = 0.5; k < 1; k += 0.05) {
      const p = t.poseAt(k)
      const d = focus.clone().sub(p.position)
      expect(Math.abs(turn(p.yaw, Math.atan2(-d.x, -d.z)))).toBeLessThan(0.45)
    }
  })

  it('시선이 홱 돌지 않는다(목표를 지나쳐 가는 길)', () => {
    const t = new Travel(pose(0, 300, -3000, 0), pose(0, 3, 0, 0), { groundAt: flat })
    let last = t.poseAt(0).yaw
    for (let k = 0.02; k <= 1; k += 0.02) {
      const { yaw } = t.poseAt(k)
      expect(Math.abs(turn(last, yaw)) / (t.seconds * 0.02)).toBeLessThan(3.2)
      last = yaw
    }
  })
})

it('사원수와 각을 오가도 같다', () => {
  const p = { yaw: 2.4, pitch: -0.3, roll: 0.02 }
  const r = fromQuaternion(toQuaternion(p))
  expect(r.yaw).toBeCloseTo(p.yaw)
  expect(r.pitch).toBeCloseTo(p.pitch)
  expect(r.roll).toBeCloseTo(p.roll)
})
