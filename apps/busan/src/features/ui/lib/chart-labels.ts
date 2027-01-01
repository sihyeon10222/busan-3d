export interface Label<T> {
  item: T
  /** 지도 위의 자리(0~1)와 글자 수 */
  x: number
  y: number
  length: number
}

/** 좁은 화면의 지도는 190px쯤이고, 12px 글자 한 자가 그 6%, 한 줄이 7%다. */
const GLYPH = 0.06
const LINE = 0.07

/**
 * 이름이 지도 밖으로 잘리지 않는 자리. 이름은 점 위에 얹되, 위쪽에 자리가 없으면 점 아래에 두고 양 끝에서는 안으로 민다.
 */
export const fitLabel = (x: number, y: number, length: number) => {
  const half = Math.min(0.5, (length * GLYPH) / 2)
  return { x: Math.min(1 - half, Math.max(half, x)), below: y < LINE * 1.4 }
}

/**
 * 누른 자리에서 가장 가까운 점. reach(px) 안에 없으면 null.
 * 지도가 작아 이웃 권역의 점이 서로 포개진다. 위에 놓인 점이 받게 두면 서면을 눌러도 전포로 간다
 */
export const nearestSpot = <T extends { x: number; y: number }>(spots: readonly T[], x: number, y: number, reach: number): T | null => {
  let best: T | null = null
  let least = reach
  for (const s of spots) {
    const d = Math.hypot(s.x - x, s.y - y)
    if (d <= least) [best, least] = [s, d]
  }
  return best
}

/** 겹치지 않는 이름만 고른다. 앞에 놓인 것이 먼저다. */
export const pickLabels = <T>(labels: Label<T>[]): T[] => {
  const kept: Label<T>[] = []
  for (const l of labels) {
    const fit = fitLabel(l.x, l.y, l.length)
    // 점 아래로 내린 이름은 위에 얹은 것보다 두 줄쯤 낮게 놓인다
    const at = { ...l, x: fit.x, y: fit.below ? l.y + LINE * 2 : l.y }
    const clash = kept.some((k) => Math.abs(k.y - at.y) < LINE && Math.abs(k.x - at.x) < ((k.length + at.length) / 2) * GLYPH + 0.01)
    if (!clash) kept.push(at)
  }
  return kept.map((k) => k.item)
}
