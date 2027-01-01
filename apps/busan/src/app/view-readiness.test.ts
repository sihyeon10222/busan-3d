import { PerspectiveCamera } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { createViewReadiness, widened } from './view-readiness'

describe('widened', () => {
  it('사방으로 같은 각도만큼 넓힌다', () => {
    const c = new PerspectiveCamera(40, 0.5, 1, 1000)
    const w = widened(c, 10)
    const across = (x: PerspectiveCamera) => (Math.atan(Math.tan((x.fov * Math.PI) / 360) * x.aspect) * 180) / Math.PI
    expect(w.fov / 2).toBeCloseTo(30)
    expect(across(w)).toBeCloseTo(across(c) + 10)
  })
})

describe('createViewReadiness', () => {
  it('화면에 드는 타일과 고개를 조금 돌리면 들 타일을 가른다', () => {
    const sight = createViewReadiness({ x09_y12: { lods: 'cd' }, x12_y12: { lods: 'cd' }, x09_y05: { lods: 'cd' } }, () => undefined)
    // 북쪽(-z)을 보는 좁은 화각
    const c = new PerspectiveCamera(30, 1, 1, 50000)
    c.position.set(500, 50, 0)
    c.updateMatrixWorld()
    sight.look(c)
    expect([sight.has('x09_y12'), sight.soon('x09_y12')]).toEqual([true, true])
    expect([sight.has('x12_y12'), sight.soon('x12_y12')]).toEqual([false, true])
    expect(sight.soon('x09_y05')).toBe(false)
  })
})
