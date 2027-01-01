import { PerspectiveCamera, Vector3, Vector4 } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { clipAtWater, placeMirrorCamera } from './mirror-view'

const eye = (y: number, toward: [number, number, number], fov = 40) => {
  const c = new PerspectiveCamera(fov, 1.6, 0.3, 1e5)
  c.position.set(10, y, 20)
  c.lookAt(...toward)
  c.updateMatrixWorld()
  return c
}
/** 뒤집힌 카메라의 그림에서 그 방향이 놓이는 자리(-1~1) */
const at = (c: PerspectiveCamera, p: Vector3) => {
  const q = new Vector4(p.x, p.y, p.z, 1).applyMatrix4(c.matrixWorldInverse).applyMatrix4(c.projectionMatrix)
  return { x: q.x / q.w, y: q.y / q.w, z: q.z / q.w, w: q.w }
}

describe('placeMirrorCamera', () => {
  it('수면 아래 같은 거리에 놓인다', () => {
    const c = new PerspectiveCamera()
    placeMirrorCamera(c, eye(50, [10, 40, -500]), 2)
    expect(c.position.toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([10, -46, 20])
  })

  it('망원 화각에서도 물결이 비추는 15도 위의 하늘까지 담는다', () => {
    const c = new PerspectiveCamera()
    placeMirrorCamera(c, eye(5, [10, 6, -500], 14), 0)
    const up = (deg: number) => new Vector3(10, -5 + Math.tan((deg * Math.PI) / 180) * 1000, 20 - 1000)
    expect(Math.abs(at(c, up(0)).y)).toBeLessThan(1)
    expect(Math.abs(at(c, up(15)).y)).toBeLessThan(1)
  })

  it('똑바로 내려다볼 때도 값이 깨지지 않는다', () => {
    const c = new PerspectiveCamera()
    placeMirrorCamera(c, eye(300, [10, 0, 19.9]), 0)
    expect(c.matrixWorld.elements.every(Number.isFinite) && c.projectionMatrix.elements.every(Number.isFinite)).toBe(true)
  })

  it('수면에서 깊이가 1이고, 그 위에서는 0과 1 사이, 아래에서는 1을 넘어 잘린다', () => {
    const c = new PerspectiveCamera()
    placeMirrorCamera(c, eye(60, [10, 40, -300]), 0)
    clipAtWater(c, 60)
    expect(at(c, new Vector3(10, 0, -200)).z).toBeCloseTo(1, 5)
    for (const y of [1, 30, 80]) {
      const z = at(c, new Vector3(10, y, -200)).z
      expect(z).toBeGreaterThan(0)
      expect(z).toBeLessThan(1)
    }
    expect(at(c, new Vector3(10, -3, -200)).z).toBeGreaterThan(1)
  })
})
