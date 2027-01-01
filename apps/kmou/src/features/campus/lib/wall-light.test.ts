import { expect, test } from 'vitest'
import type { Container } from '../../../shared/lib/container'
import { createWallLight } from './wall-light'

/** x = 0의 벽 한 장(z 0~4, 높이 0~3, 방 1). 빛 지도의 왼쪽 반은 어둡고 오른쪽 반은 밝다 */
const wall = {
  head: { sections: [] },
  data: {
    i_pos: new Float32Array([0, 0, 0, 0, 0, 4, 0, 3, 4, 0, 3, 0]),
    i_uv1: new Uint16Array([0, 0, 65535, 0, 65535, 65535, 0, 65535]),
    i_mat: new Uint8Array([0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0]),
    i_idx: new Uint16Array([0, 1, 2, 0, 2, 3]),
  },
} as unknown as Container
const px = { width: 2, height: 1, pixels: new Uint8ClampedArray([0, 0, 102, 255, 0, 0, 204, 255]) }

test('벽에 건 것은 그 자리의 빛을 방의 평균에 견준 몫으로 받는다', () => {
  const light = createWallLight(wall, px, [1, 1, 1], { 1: [0, 0, 0.32] })
  // 벽은 -x 쪽에 있고(yaw = 파이) 방은 +x 쪽이다. 어두운 반: 0.4의 제곱 = 0.16, 밝은 반: 0.8의 제곱 = 0.64
  expect(light.at(1, 0, 1.5, 1, Math.PI)![2]).toBeCloseTo(0.16 / (0.32 * 0.75))
  expect(light.at(1, 0, 1.5, 3, Math.PI)![2]).toBeCloseTo(0.64 / (0.32 * 0.75))
})

test('벽에서 떨어져 놓였거나 다른 방의 벽이면 값이 없다', () => {
  const light = createWallLight(wall, px, [1, 1, 1], { 1: [0, 0, 0.32], 2: [0, 0, 0.32] })
  expect(light.at(1, 0.4, 1.5, 1, Math.PI)).toBeUndefined()
  expect(light.at(2, 0, 1.5, 1, Math.PI)).toBeUndefined()
})
