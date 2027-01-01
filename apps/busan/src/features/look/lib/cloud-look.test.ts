import { Color } from 'three/webgpu'
import { CLOUD_FLOOR } from '../../../shared/tsl/world'
import { describe, expect, it } from 'vitest'
import { CLOUD, OUTSKIRTS, blendOf, cloudPassed, cloudToneColors, wrapped } from './cloud-look'

describe('구름', () => {
  it('볕 받는 쪽이 그늘진 밑면보다 밝고, 해가 없어도 하늘빛으로 보인다', () => {
    const day = cloudToneColors(new Color(8, 7, 6), new Color(0.2, 0.25, 0.3))
    expect(day.bright.g).toBeGreaterThan(day.dark.g * 1.5)
    const dark = cloudToneColors(new Color(0, 0, 0), new Color(0.2, 0.25, 0.3))
    expect(dark.dark.b).toBeGreaterThan(0)
  })

  it('바람이 판을 한 바퀴 돌아도 옮길 거리는 가까운 쪽으로 센다', () => {
    expect(wrapped(0.98 - 0.01)).toBeCloseTo(-0.03, 6)
    expect(wrapped(0.01 - 0.98)).toBeCloseTo(0.03, 6)
  })

  it('구름 높이로 오를수록 끝까지 옅어진다', () => {
    expect(blendOf(900, 1200, 800)).toBe(0)
    expect(blendOf(900, 1200, 1300)).toBe(1)
  })

  it('구름 밑면을 지나 오르면 구름과 그늘이 함께 사라진다', () => {
    expect(cloudPassed(600)).toBe(0)
    expect(cloudPassed(CLOUD.base)).toBe(1)
    expect(cloudPassed(1100)).toBeGreaterThan(0)
  })

  it('도시 밖의 구름은 밀도장이 담는 범위를 넘지 않는다', () => {
    expect(OUTSKIRTS.most).toBeLessThanOrEqual(1 - CLOUD_FLOOR)
  })
})
