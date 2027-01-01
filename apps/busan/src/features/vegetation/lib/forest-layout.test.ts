import { describe, expect, it } from 'vitest'
import { CHUNK, forestKinds, holds, plantChunk, type DensityMap } from './forest-layout'
import { FAR_KINDS } from './tree-block'

const names = ['black_pine_a', 'black_pine_b', 'black_pine_c', 'broadleaf_a', 'broadleaf_b', 'broadleaf_c', 'zelkova_a', 'needle_a', 'shrub_a']
/** 동쪽은 활엽수림, 서쪽은 솔숲, 가장자리는 대숲 */
const kinds = forestKinds(names, (x, _z, edge) => (edge ? 'bamboo' : x < -3950 ? 'pine' : 'broadleaf'))
/** x05_y08의 서쪽 절반만 숲. 타일은 x -4000~-3000, z 0~1000 */
const half = (): DensityMap => {
  const map = new Uint8Array(256 * 256)
  for (let r = 0; r < 256; r++) map.fill(255, r * 256, r * 256 + 128)
  return { id: 'x05_y08', size: 256, map }
}
/** 서쪽 절반은 공원처럼 성기고 동쪽 절반은 빽빽한 타일 */
const park = (): DensityMap => {
  const map = new Uint8Array(256 * 256)
  for (let r = 0; r < 256; r++) map.fill(20, r * 256, r * 256 + 128).fill(255, r * 256 + 128, (r + 1) * 256)
  return { id: 'x05_y08', size: 256, map }
}
const ground = (x: number, z: number) => x * 0.01 + z * 0.02

describe('plantChunk', () => {
  it('같은 조각은 늘 같은 나무를 낸다', () => {
    const a = plantChunk(half(), -32, 3, kinds, ground, 'dense')!
    const b = plantChunk(half(), -32, 3, kinds, ground, 'dense')!
    expect(a.count).toBeGreaterThan(0)
    expect(b.pos).toEqual(a.pos)
    expect(b.kind).toEqual(a.kind)
  })

  it('밀도가 0인 곳에는 심지 않고, 조각 밖으로 나가지 않는다', () => {
    expect(plantChunk(half(), -25, 3, kinds, ground, 'dense')).toBeNull()
    const b = plantChunk(half(), -32, 3, kinds, ground, 'dense')!
    for (let i = 0; i < b.count; i++) {
      const [x, y, z] = b.pos.subarray(i * 4, i * 4 + 3)
      expect(x).toBeGreaterThanOrEqual(-32 * CHUNK)
      expect(x).toBeLessThan(-31 * CHUNK)
      expect(z).toBeGreaterThanOrEqual(3 * CHUNK)
      expect(z).toBeLessThan(4 * CHUNK)
      expect(y).toBeCloseTo(ground(x, z) - 0.15, 2)
    }
  })

  it('빽빽한 숲의 나무 수가 원본의 솎은 밀도(0.04그루/m2)와 맞는다', () => {
    const b = plantChunk(half(), -32, 3, kinds, ground, 'dense')!
    const trees = Array.from(b.kind.subarray(0, b.count)).filter((k) => k !== kinds.shrub).length
    expect(trees / CHUNK ** 2).toBeCloseTo(0.04, 2)
  })

  it('덮개가 없는 성긴 나무와 덮개가 있는 숲을 겹치지 않게 나눈다', () => {
    const lone = plantChunk(park(), -32, 3, kinds, ground, 'lone')!
    expect(plantChunk(park(), -32, 3, kinds, ground, 'dense')).toBeNull()
    expect(plantChunk(park(), -25, 3, kinds, ground, 'lone')).toBeNull()
    expect(lone.count).toBeGreaterThan(5)
    for (let i = 0; i < lone.count; i++) expect(FAR_KINDS[lone.far[i]]).toBe(lone.kind[i] === kinds.shrub ? 'scrub' : 'lone')
  })
})

describe('수종 갈래', () => {
  it('솔숲 자리에는 솔이, 활엽수림 자리에는 활엽수가 주로 선다', () => {
    const share = (cx: number, of: string) => {
      const b = plantChunk(half(), cx, 3, kinds, ground, 'dense')!
      const trees = Array.from(b.kind.subarray(0, b.count)).filter((k) => k !== kinds.shrub)
      return trees.filter((k) => names[k].startsWith(of)).length / trees.length
    }
    // 조각 -32는 x -4000~-3875: 서쪽 50m는 솔숲. 숲 가장자리에서 먼 서쪽 끝 조각이다
    expect(share(-32, 'black_pine')).toBeGreaterThan(0.2)
    // 조각 -30은 x -3750~-3625: 모두 활엽수림이고 가장자리(x -3500)에서 47m 넘게 떨어져 있다
    // 활엽수림에도 솔이 셋에 하나쯤 섞이지만 활엽수가 더 많다
    expect(share(-30, 'broadleaf')).toBeGreaterThan(share(-30, 'black_pine') * 1.4)
  })

  it('마을 가까운 숲 가장자리의 대숲은 가늘고 키가 크다', () => {
    // 조각 -29는 x -3625~-3500: 동쪽 끝이 숲의 가장자리다
    const b = plantChunk(half(), -29, 3, kinds, ground, 'dense')!
    let slim = 0
    let trees = 0
    for (let i = 0; i < b.count; i++) {
      if (b.kind[i] === kinds.shrub) continue
      trees++
      if (b.scale[i * 4] < b.scale[i * 4 + 1] * 0.75) slim++
    }
    expect(slim / trees).toBeGreaterThan(0.2)
  })
})

describe('holds', () => {
  it('조각에 그 갈래의 칸이 있는지 알려 준다', () => {
    expect([holds(park(), -32, 3, 'lone'), holds(park(), -32, 3, 'dense')]).toEqual([true, false])
    expect([holds(park(), -25, 3, 'lone'), holds(park(), -25, 3, 'dense')]).toEqual([false, true])
    expect(holds(half(), -25, 3, 'lone') || holds(half(), -25, 3, 'dense')).toBe(false)
  })
})

describe('빈 비탈의 덤불과 줄지어 심은 나무', () => {
  const all = [...names, 'cherry_a', 'cherry_b', 'ginkgo_a', 'ginkgo_b']
  const more = forestKinds(all, () => 'broadleaf')
  const tile = (): DensityMap => {
    const scrub = new Uint8Array(256 * 256)
    for (let r = 0; r < 32; r++) scrub.fill(200, r * 256, r * 256 + 32)
    // 타일 북서쪽 끝 조각에 셋, 남동쪽 끝에 하나
    const rows = Uint16Array.from([1000, 1000, 5, 1500, 1000, 5, 2000, 1000, 5, 65000, 65000, 9])
    return { id: 'x05_y08', size: 256, map: new Uint8Array(256 * 256), scrub, rows }
  }
  // x05_y08: x -4000~-3000, z 0~1000
  it('덤불 밀도가 있는 조각에만 덤불과 어린 나무를 심는다', () => {
    const b = plantChunk(tile(), -32, 0, more, ground, 'scrub')!
    expect(b.count).toBeGreaterThan(350)
    expect(new Set(b.far.subarray(0, b.count))).toEqual(new Set([FAR_KINDS.indexOf('bush')]))
    expect(plantChunk(tile(), -30, 3, more, ground, 'scrub')).toBeNull()
    expect([holds(tile(), -32, 0, 'scrub'), holds(tile(), -30, 3, 'scrub')]).toEqual([true, false])
  })

  it('줄지어 심은 나무는 자료의 자리에 서고 같은 조각은 늘 같다', () => {
    const b = plantChunk(tile(), -32, 0, more, ground, 'rows')!
    expect(b.count).toBe(3)
    expect(b.pos[0]).toBeCloseTo(-4000 + (1000 / 65535) * 1000, 2)
    expect(b.pos[2]).toBeCloseTo((1000 / 65535) * 1000, 2)
    expect(plantChunk(tile(), -32, 0, more, ground, 'rows')).toEqual(b)
    expect([holds(tile(), -32, 0, 'rows'), holds(tile(), -25, 7, 'rows'), holds(tile(), -29, 3, 'rows')]).toEqual([true, true, false])
  })

  it('옛 자료(덤불과 줄이 없음)에서도 돈다', () => {
    const old = half()
    expect(plantChunk(old, -32, 3, kinds, ground, 'scrub')).toBeNull()
    expect(plantChunk(old, -32, 3, kinds, ground, 'rows')).toBeNull()
    expect(holds(old, -32, 3, 'rows')).toBe(false)
  })
})
