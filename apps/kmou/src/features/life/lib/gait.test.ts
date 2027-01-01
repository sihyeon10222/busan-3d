import { describe, expect, it } from 'vitest'
import { footAt, matrixOf, sitPose, standPose, walkPose, type Skeleton, type V3, type Walk } from './gait'

/** scripts/kit/person.py의 JOINTS와 같은 뼈대 */
const right: Record<string, V3> = {
  thigh: [0, 0.91, 0.088],
  shin: [0.008, 0.5, 0.092],
  foot: [-0.022, 0.085, 0.095],
  toe: [0.118, 0.028, 0.1],
  arm: [-0.012, 1.415, 0.178],
  fore: [-0.018, 1.15, 0.268],
  hand: [0.008, 0.915, 0.335],
}
const middle: Record<string, V3> = { hips: [0, 0.95, 0], spine: [-0.005, 1.06, 0], chest: [-0.012, 1.22, 0], neck: [-0.016, 1.46, 0], head: [-0.004, 1.555, 0] }
const skeleton: Skeleton = {
  names: [...Object.keys(middle), ...Object.keys(right).map((k) => k + 'R'), ...Object.keys(right).map((k) => k + 'L')],
  joints: [...Object.values(middle), ...Object.values(right), ...Object.values(right).map(([x, y, z]): V3 => [x, y, -z])],
}
const WALKS: Walk[] = [
  { stride: 1.28, swing: 1, hips: 1 },
  { stride: 1.16, swing: 0.8, hips: 1.25, hold: 'strap' },
  { stride: 1.04, swing: 0.6, hips: 0.9, hold: 'phone' },
]
/** 쉬는 자세의 점이 뼈를 따라 옮겨 간 자리 */
const move = (pose: ReturnType<typeof walkPose>, bone: string, p: V3): V3 => {
  const m = matrixOf(skeleton, pose, skeleton.names.indexOf(bone))
  return [0, 1, 2].map((i) => m[i * 4] * p[0] + m[i * 4 + 1] * p[1] + m[i * 4 + 2] * p[2] + m[i * 4 + 3]) as V3
}
const HEEL: V3 = [-0.085, 0, 0.095]
const BALL: V3 = [0.118, 0, 0.1]

describe('걸음', () => {
  it('디딘 점은 땅에서 미끄러지지 않는다', () => {
    for (const w of WALKS) {
      // 발바닥 전체가 닿은 동안(0.1~0.36)에는 뒤꿈치가, 뒤꿈치를 든 동안(0.36~0.6)에는 앞꿈치가 몸의 빠르기 그대로 뒤로 간다
      for (const [bone, point, from, to] of [
        ['footR', HEEL, 0.005, 0.35],
        ['footR', BALL, 0.12, 0.6],
      ] as const) {
        const start = move(walkPose(skeleton, from, w), bone, point)
        for (let p = from; p <= to; p += 0.02) {
          const now = move(walkPose(skeleton, p, w), bone, point)
          expect(Math.abs(now[0] + (p - from) * w.stride - start[0])).toBeLessThan(0.012)
          expect(Math.abs(now[1])).toBeLessThan(0.012)
          expect(Math.abs(now[2] - start[2])).toBeLessThan(0.02)
        }
      }
    }
  })

  it('왼발은 오른발보다 반 주기 늦다', () => {
    const w = WALKS[0]
    const l = move(walkPose(skeleton, 0.7, w), 'footL', [HEEL[0], HEEL[1], -HEEL[2]])
    const r = move(walkPose(skeleton, 0.2, w), 'footR', HEEL)
    expect(l[0]).toBeCloseTo(r[0], 6)
    expect(l[1]).toBeCloseTo(r[1], 6)
  })

  it('어느 때도 발이 땅속으로 들어가지 않고, 다리가 닿지 않는 자리로 뻗지 않는다', () => {
    for (const w of WALKS)
      for (let p = 0; p < 1; p += 0.01) {
        const pose = walkPose(skeleton, p, w)
        for (const q of [HEEL, BALL]) expect(move(pose, 'footR', q)[1]).toBeGreaterThan(-0.012)
        expect(move(pose, 'toeR', [0.18, 0, 0.1])[1]).toBeGreaterThan(-0.02)
        // 정강이뼈의 끝이 발목과 만난다(다리가 모자라면 떨어진다)
        const shin = move(pose, 'shinR', right.foot)
        const foot = move(pose, 'footR', right.foot)
        expect(Math.hypot(...shin.map((v, i) => v - foot[i]))).toBeLessThan(0.012)
      }
  })

  it('한 주기가 이어진다: 떼는 순간과 닿는 순간에 발이 튀지 않는다', () => {
    for (const w of WALKS) {
      let before = footAt(0.999, w, right.foot)
      for (let p = 0; p < 1; p += 0.005) {
        const now = footAt(p, w, right.foot)
        expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(0.035)
        expect(Math.abs(now.tilt - before.tilt)).toBeLessThan(0.09)
        before = now
      }
    }
  })

  it('팔은 반대쪽 다리와 함께 나간다', () => {
    const pose = walkPose(skeleton, 0, WALKS[0])
    // 오른발이 앞에 닿는 때 왼손이 앞에 있다
    expect(pose.footR.at[0]).toBeGreaterThan(0.2)
    expect(pose.handL.at[0]).toBeGreaterThan(pose.handR.at[0] + 0.2)
  })
})

describe('서기와 앉기', () => {
  it('서 있는 동안 두 발이 움직이지 않는다', () => {
    for (const kind of ['idle', 'phone', 'talk'] as const) {
      const a = standPose(skeleton, 0, kind)
      for (let p = 0; p < 1; p += 0.1) {
        const b = standPose(skeleton, p, kind)
        for (const f of ['footR', 'footL']) expect(b[f].at).toEqual(a[f].at)
        expect(Math.hypot(...move(b, 'shinL', [-0.022, 0.085, -0.095]).map((v, i) => v - b.footL.at[i]))).toBeLessThan(0.01)
      }
    }
  })

  it('휴대폰을 보는 손은 가슴 높이의 몸 앞에 있다', () => {
    const p = standPose(skeleton, 0, 'phone')
    expect(p.handR.at[1]).toBeGreaterThan(1.05)
    expect(p.handR.at[0]).toBeGreaterThan(0.2)
  })

  it('앉으면 엉덩이가 앉는 판에 얹히고 발은 땅에 있다', () => {
    const p = sitPose(skeleton, 0.3, true)
    // 넓적다리의 두께(약 0.1m)만큼 위에 관절이 있다
    expect(p.thighR.at[1]).toBeGreaterThan(0.5)
    expect(p.thighR.at[1]).toBeLessThan(0.6)
    expect(p.footR.at[1]).toBeCloseTo(0.085, 6)
    expect(p.shinR.at[1]).toBeGreaterThan(0.42)
    expect(p.shinR.at[0]).toBeGreaterThan(0.25)
  })
})
