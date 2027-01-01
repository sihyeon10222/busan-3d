import { Group } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { blocksClearing, zoneShown, type Clearing } from './feature'

const street: Clearing = { x: 0, y: 4, z: 0, dx: 0, dz: -1, radius: 3, reach: 20 }

describe('blocksClearing', () => {
  it('높이를 모르는 물체도 막는 것으로 친다', () => {
    expect(blocksClearing([street], 1, 0, 1)).toBe(true)
  })
  it('보는 쪽으로는 멀리까지, 뒤쪽은 둘레만 비운다', () => {
    expect(blocksClearing([street], 0, -18, 1, 2, 3)).toBe(true)
    expect(blocksClearing([street], 0, 18, 1, 2, 3)).toBe(false)
  })
  it('멀수록 넓게 비운다', () => {
    expect(blocksClearing([street], 8, 0, 1, 2, 3)).toBe(false)
    expect(blocksClearing([street], 8, -20, 1, 2, 3)).toBe(true)
  })
  it('카메라보다 한참 낮거나 높은 물체는 둔다', () => {
    expect(blocksClearing([street], 0, -2, 1, -20, 5)).toBe(false)
    expect(blocksClearing([street], 0, -2, 1, 30, 5)).toBe(false)
  })
})

describe('zoneShown', () => {
  it('묶음이 장면에 있고 보일 때만 켜진 것으로 친다', () => {
    const scene = new Group()
    const zone = new Group()
    zone.name = 'zone-bukhang'
    expect(zoneShown(scene, 'bukhang')).toBe(false)
    scene.add(zone)
    expect(zoneShown(scene, 'bukhang')).toBe(true)
    zone.visible = false
    expect(zoneShown(scene, 'bukhang')).toBe(false)
  })
})
