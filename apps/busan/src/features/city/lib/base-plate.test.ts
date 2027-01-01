import { Raycaster, Vector3, Mesh, MeshBasicMaterial } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { createPlate, plateGeometry } from './base-plate'

describe('빈 타일에 까는 판', () => {
  const slope = (x: number, z: number) => Math.max(0, 0.05 * x - 0.02 * z)

  it('지형의 높이에 놓이고 위를 본다', () => {
    const plate = createPlate({ id: 't', x: 0, z: 0, farLayer: 3 }, new MeshBasicMaterial(), slope)!
    plate.updateMatrixWorld()
    const hit = new Raycaster(new Vector3(420, 500, -330), new Vector3(0, -1, 0)).intersectObject(new Mesh().copy(plate))[0]
    expect(hit.point.y).toBeCloseTo(slope(420, -330), 1)
    expect(plate.userData.layer).toBe(3)
  })

  it('바다인 칸은 비우고, 모두 바다면 만들지 않는다', () => {
    expect(plateGeometry(0, 0, () => 0)).toBeNull()
    const half = plateGeometry(0, 0, (x) => (x > 500 ? 5 : 0))!
    expect(half.index!.count).toBeLessThan(20 * 20 * 6 * 0.6)
  })
})
