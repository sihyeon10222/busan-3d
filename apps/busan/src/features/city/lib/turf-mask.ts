import { tilePace } from '../../../shared/lib/pace'

/** 풀, 흙, 숲처럼 맨땅인 분류(scripts/web/bake_ground.py의 CLASS에서 자연 지면). 모래는 물가의 재질이 따로 있어 뺀다 */
const NATURAL = new Set([1, 4, 5, 6, 7, 8, 17])
export const isNatural = (packed: number) => NATURAL.has(packed & 31)
/** 풀이 자라는 분류: 관목과 잔디 */
export const isLawn = (packed: number) => (packed & 31) === 6 || (packed & 31) === 7

/** 한 번에 처리하는 줄 수 */
const BATCH = 96

/**
 * 분류 그림(RGBA, 빨강 = 분류)의 알파에 맨땅의 몫을 부드럽게 채운다. 0.5를 지나는 선이 풀과 포장의 경계다.
 * 분류는 1m 화소의 번호라 그대로 쓰면 경계가 계단이 되고, 섞으면 다른 번호가 된다. 맨땅인지만 [1 2 3 2 1]로 두 번 고르면 매끄러운 선이 남는다.
 */
export const fillTurfMask = async (px: Uint8Array | Uint8ClampedArray, size: number, pace = tilePace) => {
  const across = new Uint8Array(size * size)
  const last = size - 1
  const own = new Uint8Array(size)
  const edge = (i: number) => (i < 0 ? 0 : i > last ? last : i)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) own[x] = isNatural(px[(y * size + x) * 4]) ? 1 : 0
    for (let x = 0; x < size; x++) across[y * size + x] = own[edge(x - 2)] + own[edge(x + 2)] + 2 * (own[edge(x - 1)] + own[edge(x + 1)]) + 3 * own[x]
    if (y % BATCH === BATCH - 1 && pace.spent) await pace.rest()
  }
  for (let y = 0; y < size; y++) {
    const [a, b, c, d, e] = [y - 2, y - 1, y, y + 1, y + 2].map((r) => edge(r) * size)
    for (let x = 0; x < size; x++) {
      const s = across[a + x] + across[e + x] + 2 * (across[b + x] + across[d + x]) + 3 * across[c + x]
      px[(c + x) * 4 + 3] = Math.round((s * 255) / 81)
    }
    if (y % BATCH === BATCH - 1 && pace.spent) await pace.rest()
  }
}
