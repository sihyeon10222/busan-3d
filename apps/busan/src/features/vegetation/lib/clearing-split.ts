import { blocksClearing, type Clearing } from '../../../shared/lib/feature'
import type { TreeBlock } from './tree-block'

const pick = (b: TreeBlock, keep: number[]): TreeBlock => {
  const four = <T extends Float32Array | Uint8Array>(a: T) =>
    (a.constructor as unknown as { from(v: number[]): T }).from(keep.flatMap((i) => [...a.subarray(i * 4, i * 4 + 4)]))
  return {
    ...b,
    count: keep.length,
    kind: Uint16Array.from(keep, (i) => b.kind[i]),
    far: Uint16Array.from(keep, (i) => b.far[i]),
    pos: four(b.pos),
    scale: four(b.scale),
    color: four(b.color),
  }
}

export interface Split {
  /** 늘 서 있는 나무 */
  stay: TreeBlock | null
  /** 구역 이름 -> 그 구역이 켜지면 비켜 줄 나무 */
  yield: Map<string, TreeBlock>
}

/** 빈터에 걸린 나무를 가른다. 늘 비우는 자리의 나무는 버리고, 구역이 켜질 때만 비울 나무는 구역마다 따로 묶는다. */
export const splitByClearings = (b: TreeBlock, close: Clearing[]): Split => {
  if (!close.length) return { stay: b, yield: new Map() }
  const always = close.filter((c) => !c.zone)
  const zones = [...new Set(close.flatMap((c) => c.zone ?? []))].map((name) => ({ name, list: close.filter((c) => c.zone === name) }))
  const stay: number[] = []
  const away = new Map<string, number[]>()
  for (let i = 0; i < b.count; i++) {
    const hit = (list: Clearing[]) => blocksClearing(list, b.pos[i * 4], b.pos[i * 4 + 2], 3 * b.scale[i * 4], b.pos[i * 4 + 1], 9 * b.scale[i * 4 + 1])
    if (hit(always)) continue
    const zone = zones.find((z) => hit(z.list))
    if (!zone) stay.push(i)
    else if (away.has(zone.name)) away.get(zone.name)!.push(i)
    else away.set(zone.name, [i])
  }
  return {
    stay: stay.length ? pick(b, stay) : null,
    yield: new Map([...away].map(([name, list]) => [name, pick(b, list)])),
  }
}

/** 가로수와 그 밑동의 자리(street-trees.ts) */
interface StreetRow {
  block: TreeBlock
  pits: { x: number; y: number; z: number }[]
}

/**
 * 눈높이 화각의 코앞을 막는 가로수를 뺀다. 보도에 줄지어 선 나무라 카메라 옆의 한두 그루가 화면의 절반을 잎으로 덮는다.
 * 밑동의 보호판도 함께 걷는다.
 */
export const clearStreet = <T extends StreetRow>(s: T | null, open: Clearing[]): T | null => {
  if (!s || !open.length) return s
  const { stay } = splitByClearings(s.block, open)
  return stay && { ...s, block: stay, pits: s.pits.filter((p) => !blocksClearing(open, p.x, p.z, 3, p.y, 9)) }
}
