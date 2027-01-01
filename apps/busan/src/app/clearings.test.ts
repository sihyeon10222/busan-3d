import { describe, expect, it } from 'vitest'
import { blocksClearing } from '../shared/lib/feature'
import { createClearings, groves, heightAbove, lookouts, walkways } from './clearings'
import type { View } from './view'

describe('groves', () => {
  it('구역의 원을 three 좌표로 옮기고 구역 이름을 단다', () => {
    expect(groves([{ name: 'nampo' }, { name: 'bukhang', clear: [[-2400, -500, 3, 12]] }])).toEqual([
      { x: -2400, y: 6, z: 500, dx: 0, dz: -1, radius: 12, reach: 0, zone: 'bukhang' },
    ])
  })
})

describe('walkways', () => {
  it('산책로의 점마다 반너비만큼 비운다', () => {
    expect(walkways([[100, 200, 4, 1.5]])).toEqual([{ x: 100, y: 7, z: -200, dx: 0, dz: -1, radius: 1.5, reach: 0, trees: true }])
  })
})

const view = (id: string, pos: number[], back = [0, 0, 1]) => ({ id, pos, back }) as View
/** 동쪽으로 갈수록 높아지는 땅. 서쪽은 바다 밑 */
const slope = (x: number) => x * 0.1

describe('lookouts', () => {
  it('바다를 보는 방위로 앞을 비우고 뒤는 그대로 둔다', () => {
    const [mipo] = lookouts(() => 10)
    expect(mipo.dx).toBeLessThan(-0.9)
    const ahead = blocksClearing([mipo], mipo.x + mipo.dx * 60, mipo.z + mipo.dz * 60, 3, 10, 9)
    const behind = blocksClearing([mipo], mipo.x - mipo.dx * 60, mipo.z - mipo.dz * 60, 3, 10, 9)
    expect([ahead, behind]).toEqual([true, false])
  })
})

describe('createClearings', () => {
  const views = [
    view('hill_lane', [1500, 152.5, 0]),
    view('hill_sky', [1500, 280, 0]),
    view('sea_sky', [-500, 60, 0]),
    view('waterline', [-500, 1.8, 0]),
    view('plaza', [100, 20, 0]),
    view('ridge_tele', [3000, 316.1, 0]),
  ]
  const at = createClearings(views, [], slope).map((c) => `${c.x},${c.y}`)

  it('해발이 높아도 지면에서 가까우면 눈높이 화각이다', () => {
    expect(at).toContain('1500,152.5')
    expect(at).not.toContain('1500,280')
  })

  it('바다 위의 낮은 하늘 화각은 비우지 않고 수면 가까운 화각은 비운다', () => {
    expect(at).not.toContain('-500,60')
    expect(at).toContain('-500,1.8')
  })

  it('지면 위 14m까지 든다', () => {
    expect(at).toContain('100,20')
    expect(at).not.toContain('3000,316.1')
  })

  it('보는 쪽으로 뻗는다', () => {
    const [c] = createClearings([view('a', [0, 2, 0], [0.6, 0.1, 0.8])], [], () => 0)
    expect(c.dx).toBeCloseTo(-0.6)
    expect(c.dz).toBeCloseTo(-0.8)
    expect(c.reach).toBe(9)
  })

  it('구역 밖의 화각만 가로수를 비킨다', () => {
    const inZone = { ...view('b', [0, 2, 0]), zone: 'nampo' }
    expect(createClearings([view('a', [0, 2, 0]), inZone], [], () => 0).map((c) => c.trees)).toEqual([true, undefined])
  })
})

describe('heightAbove', () => {
  it('바다 밑의 지형은 수면으로 본다', () => {
    expect(heightAbove([0, 5, 0], () => -30)).toBe(5)
    expect(heightAbove([0, 105, 0], () => 100)).toBe(5)
  })
})
