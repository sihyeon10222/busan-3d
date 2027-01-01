import { Box3, Vector3 } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { blendAt } from './cliff-blend'
import { farthest, lodAt } from './lod-chunks'

describe('절벽이 바뀌는 거리', () => {
  it('걷는 자리에서는 정밀 바위를 멀리까지, 하늘에서는 가까이만 그린다', () => {
    expect(blendAt(0)).toEqual({ from: 200, to: 250, air: 0 })
    expect(blendAt(20)).toEqual({ from: 200, to: 250, air: 0 })
    expect(blendAt(500)).toEqual({ from: 40, to: 70, air: 1 })
  })

  it('다가가는 동안 끊기지 않고 늘어난다', () => {
    const at = Array.from({ length: 100 }, (_, i) => blendAt(i).from)
    at.slice(1).forEach((v, i) => {
      expect(v).toBeLessThanOrEqual(at[i])
      expect(at[i] - v).toBeLessThan(4)
    })
  })

  it('상자에서 가장 먼 모서리까지 잰다', () => {
    const b = new Box3(new Vector3(0, 0, 0), new Vector3(10, 0, 0))
    expect(farthest(b, new Vector3(0, 0, 0))).toBe(10)
    expect(farthest(b, new Vector3(5, 0, 0))).toBe(5)
    expect(farthest(b, new Vector3(-3, 4, 0))).toBeCloseTo(Math.hypot(13, 4))
  })
})

describe('바위 칸의 단계', () => {
  it('거리에 맞는 단계를 고르고 끝을 넘으면 마지막 단계를 쓴다', () => {
    expect(lodAt(5, [20, 75], 3, -1)).toBe(0)
    expect(lodAt(30, [20, 75], 3, -1)).toBe(1)
    expect(lodAt(300, [20, 75], 3, -1)).toBe(2)
    expect(lodAt(30, [20, 75], 1, -1)).toBe(0)
  })

  it('경계에서는 지금 단계를 조금 더 지킨다', () => {
    expect(lodAt(21, [20, 75], 3, 0)).toBe(0)
    expect(lodAt(21, [20, 75], 3, 1)).toBe(1)
    expect(lodAt(22, [20, 75], 3, 0)).toBe(1)
  })
})
