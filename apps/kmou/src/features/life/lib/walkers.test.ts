import { describe, expect, it } from 'vitest'
import { Walkers, Way } from './walkers'

const line = new Way(false, new Float32Array([0, 0, 3, 60, 0, 3]))
const square = new Way(true, new Float32Array([0, 0, 0, 40, 0, 0, 40, 40, 0, 0, 40, 0, 0, 0, 0]))
const dice = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

describe('걷는 사람', () => {
  it('걸은 거리만큼만 위상이 간다', () => {
    const w = new Walkers([square], dice(5))
    const [a] = w.add(false)
    const from = [...a.at]
    const gone = a.gone
    for (let i = 0; i < 50; i++) w.step(0.02, null)
    const moved = Math.hypot(a.at[0] - from[0], a.at[1] - from[1])
    expect(a.gone - gone).toBeGreaterThan(0.8)
    // 모퉁이를 돌지 않았으면 직선으로 간 거리와 같다
    expect(moved).toBeLessThanOrEqual(a.gone - gone + 0.4)
  })

  it('열린 길의 끝에서 쉬었다가 돌아온다', () => {
    const w = new Walkers([line], dice(3))
    const [a] = w.add(false)
    const dirs = new Set<number>()
    let rested = false
    for (let i = 0; i < 12000; i++) {
      w.step(0.02, null)
      dirs.add(a.dir)
      rested ||= a.rest > 0
      expect(a.at[0]).toBeGreaterThan(-1)
      expect(a.at[0]).toBeLessThan(61)
    }
    expect(dirs.size).toBe(2)
    expect(rested).toBe(true)
  })

  it('나란히 걷는 둘은 끝에서 함께 돌아서고, 겹치지 않고, 끝을 떠난다', () => {
    const w = new Walkers([line], dice(3))
    const [a, b] = w.add(true)
    let turns = 0
    let last = a.dir
    let near = Infinity
    let far = 0
    let apart = 0
    const middle: number[] = []
    for (let i = 0; i < 30000; i++) {
      w.step(0.02, null)
      if (a.dir !== b.dir) apart++
      if (a.dir !== last) turns++
      last = a.dir
      const d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])
      near = Math.min(near, d)
      far = Math.max(far, d)
      if (i % 50 === 0) middle.push(Math.abs(a.at[0] - 30))
    }
    // 60m를 1m/s로 걷고 쉬면 1분 남짓에 한 번 돌아선다
    expect(turns).toBeGreaterThan(4)
    expect(turns).toBeLessThan(13)
    expect(apart).toBe(0)
    expect(near).toBeGreaterThan(0.38)
    expect(far).toBeLessThan(1.4)
    expect(middle.some((d) => d < 5)).toBe(true)
  })

  it('돌아설 때도 옆으로 튀지 않고, 걷는 동안 몸이 간 만큼만 위상이 간다', () => {
    const w = new Walkers([line, square], dice(9))
    for (let i = 0; i < 8; i++) w.add(i % 3 === 0)
    const before = w.list.map((q) => [...q.at, q.gone])
    let jump = 0
    let slip = 0
    for (let i = 0; i < 24000; i++) {
      w.step(1 / 60, null)
      w.list.forEach((q, j) => {
        const [x, z, , gone] = before[j]
        const d = Math.hypot(q.at[0] - x, q.at[1] - z)
        jump = Math.max(jump, d)
        if (q.v > 0.2) slip = Math.max(slip, Math.abs(q.gone - gone - d))
        before[j] = [...q.at, q.gone]
      })
    }
    expect(jump).toBeLessThan(0.05)
    expect(slip).toBeLessThan(1e-6)
  })

  it('마주 오는 사람이 있으면 짝은 앞뒤로 서서 비켜 간다', () => {
    const w = new Walkers([square], dice(21))
    for (let i = 0; i < 6; i++) w.add(i % 2 === 0)
    w.list.forEach((q, i) => {
      if (i > 2) return
      q.dir = 1
    })
    for (let i = 0; i < 1500; i++) w.step(0.04, null)
    let met = 0
    let near = Infinity
    for (let i = 0; i < 12000; i++) {
      w.step(0.04, null)
      w.list.forEach((a, j) =>
        w.list.slice(j + 1).forEach((b) => {
          if (a.dir === b.dir) return
          const d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])
          if (d < 1) met++
          near = Math.min(near, d)
        }),
      )
    }
    expect(met).toBeGreaterThan(0)
    expect(near).toBeGreaterThan(0.4)
  })

  it('앞사람을 뚫고 지나가지 않고, 둘은 나란히 걷는다', () => {
    const w = new Walkers([square], dice(11))
    for (let i = 0; i < 9; i++) w.add(i % 3 === 0)
    for (let i = 0; i < 1500; i++) w.step(0.04, null)
    for (let i = 0; i < 3000; i++) {
      w.step(0.04, null)
      w.list.forEach((a, j) =>
        w.list.slice(j + 1).forEach((b) => {
          const d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])
          if (a.mate === b) expect(d).toBeLessThan(1.6)
          else if (a.dir === b.dir) expect(d).toBeGreaterThan(0.45)
        }),
      )
    }
  })

  it('앞을 막은 사람 앞에서 멈춘다', () => {
    const w = new Walkers([square], dice(5))
    const [a] = w.add(false)
    const c = Math.cos(a.yaw)
    const s = -Math.sin(a.yaw)
    const block = { x: a.at[0] + c * 4, z: a.at[1] + s * 4 }
    for (let i = 0; i < 400; i++) w.step(0.03, block)
    expect(a.v).toBeLessThan(0.05)
    expect(Math.hypot(block.x - a.at[0], block.z - a.at[1])).toBeGreaterThan(0.7)
  })
})
