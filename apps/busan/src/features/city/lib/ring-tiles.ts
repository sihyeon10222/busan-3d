import type { TileIndex } from './city-streamer'

export type RingLevel = 0 | 1 | 2

/**
 * 도시 범위 밖 띠 타일을 기기 단계에 맞게 추린다. 띠는 도시에 새로 더한 것이라 낮은 단계의 짐이 늘지 않게 한다.
 * 2 = 모두, 1 = 가장 먼 단계(상자 건물, 50m 격자)만, 0 = 없음
 */
export const pickRing = (index: TileIndex, level: RingLevel): TileIndex => ({
  ...index,
  tiles: Object.fromEntries(
    Object.entries(index.tiles).flatMap(([id, t]) => {
      if (!t.ring || level === 2) return [[id, t]]
      if (level === 0) return []
      return t.lods.includes('d') ? [[id, { ...t, lods: 'd' }]] : []
    }),
  ),
})

/** 기기 단계(또는 주소의 ring=0~2)가 정하는 띠의 수준 */
export const ringLevel = (tier: number, option: RingLevel | undefined, query: string | null): RingLevel => {
  if (query === '0' || query === '1' || query === '2') return Number(query) as RingLevel
  return option ?? (tier === 0 ? 2 : 1)
}

/** 먼 산줄기의 파일. 띠 타일을 쓸 때는 그 자리를 띠의 지면 아래로 낮춘 판을 받는다. 낮춘 판만 쓰면 9km 경계에 단이 진다 */
export const outerFile = (index: TileIndex) => (Object.values(index.tiles).some((t) => t.ring) ? 'global/outer_ring.bin' : 'global/outer.bin')
