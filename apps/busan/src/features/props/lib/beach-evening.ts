import type { InstanceBlock } from '../../../shared/scene/instance-field'
import { rollAt } from './street-wear'
import { emptyBlock } from './tile-points'

/** 물에 발을 담근 사람(m). 밤에는 갈아입힐 사람이 아니다 */
const DRY = 0.25
/** 저녁 바닷가에 세울 거리 원형. 정장과 서류 가방(walk_c), 긴 외투(walk_b), 셔츠에 재킷(stand_a)은 모래밭에서 어색하다 */
const CASUAL = new Set(['walk_a', 'walk_d', 'walk_e', 'walk_g', 'walk_h', 'stand_b', 'stand_c'])

/**
 * 밤의 모래밭. 걷거나 서 있던 해변의 사람을 그 자리의 거리 옷차림으로 바꾼다. 앉고 누운 사람과 물에 든 사람은 돌아갔다.
 * shore, city = 두 무리의 원형 이름(InstanceBlock.proto가 가리키는 차례). 바꿀 사람이 없으면 null
 */
export const eveningOf = (b: InstanceBlock, shore: string[], city: string[]): InstanceBlock | null => {
  const walk = city.flatMap((k, i) => (CASUAL.has(k) && k.startsWith('walk_') ? [i] : []))
  const stand = city.flatMap((k, i) => (CASUAL.has(k) && k.startsWith('stand_') ? [i] : []))
  const to: [number, number][] = []
  for (let i = 0; i < b.count; i++) {
    const name = shore[b.proto[i]]
    const group = name.startsWith('shore_walk_') ? walk : name.startsWith('shore_stand_') ? stand : []
    if (!group.length || b.pos[i * 4 + 1] < DRY) continue
    to.push([i, group[Math.floor(rollAt(b.pos[i * 4], b.pos[i * 4 + 2], 5) * group.length)]])
  }
  if (!to.length) return null
  const out = emptyBlock(to.length)
  to.forEach(([i, k], j) => {
    out.proto[j] = k
    out.pos.set(b.pos.subarray(i * 4, i * 4 + 4), j * 4)
    out.scale.set(b.scale.subarray(i * 4, i * 4 + 4), j * 4)
  })
  return out
}
