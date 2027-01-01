import type { Container } from '../../../shared/lib/container'
import { NO_TILT, type InstanceBlock } from '../../../shared/scene/instance-field'
import { BASE, STEP, emptyBlock } from './tile-points'
import type { Span } from './wire-strands'

/** 길이와 높이 차를 배율 자리에 실을 때의 눈금과, 높이 차에 더해 둔 값(scripts/tiles/tile_street.py) */
const UNIT = 1 / 256
const RISE_BASE = 100

/** 타일 점은 묶음 번호 순서로 놓여 있다. 한 묶음의 [시작, 끝) */
export const groupRange = (p: Uint16Array, group: number): [number, number] => {
  const all = p.length / 4
  let from = 0
  while (from < all && p[from * 4 + 3] >> 8 < group) from++
  let to = from
  while (to < all && p[to * 4 + 3] >> 8 === group) to++
  return [from, to]
}

/**
 * 전선의 경간과 인입선. 점 하나가 선 하나다: 자리 = 한쪽 끝, 회전 = 방위(동쪽에서 북쪽으로), 배율 = 수평 길이, 높이 차 + 100, 처짐.
 * 색 자리에는 통신선 가닥 수, 깃발(1 = 고압선), 씨앗이 들어 있다. 자리는 타일 안의 좌표(위치 양자화의 원점 기준 m)로 돌려준다.
 */
export const decodeSpans = (c: Container, group: number, span: number, drop: number): Span[] => {
  const p = c.data.p_pos as Uint16Array | undefined
  if (!p || span < 0) return []
  const rs = c.data.p_rs as Uint16Array
  const col = c.data.p_col as Uint8Array
  const [from, to] = groupRange(p, group)
  const out: Span[] = []
  for (let i = from; i < to; i++) {
    const kind = p[i * 4 + 3] & 255
    if (kind !== span && kind !== drop) continue
    const s = i * 4
    const yaw = (rs[s] / 65535) * 2 * Math.PI
    const length = rs[s + 1] * UNIT
    const a: [number, number, number] = [p[s] * STEP, p[s + 1] * STEP, p[s + 2] * STEP]
    out.push({
      a,
      // three의 z는 남쪽이 +라 북쪽 성분의 부호가 뒤집힌다
      b: [a[0] + Math.cos(yaw) * length, a[1] + rs[s + 2] * UNIT - RISE_BASE, a[2] - Math.sin(yaw) * length],
      sag: rs[s + 3] * UNIT,
      comm: col[s],
      high: (col[s + 1] & 1) === 1,
      seed: col[s + 2],
      drop: kind === drop,
    })
  }
  return out
}

/**
 * 걷는 사람. 자리 = 구간의 시작, 회전 = 걷는 방위, 배율 = 구간 길이, 높이 차 + 100, 속도(m/s).
 * 인스턴스의 배율 자리에 (길이, 높이 차, 속도)를 그대로 실어 보내고 walker-material.ts가 시간으로 자리를 계산한다.
 * keep(0~1)보다 큰 난수의 사람은 뺀다(기기 단계에서 수를 줄인다).
 */
export const decodeWalkers = (c: Container, group: number, first: number, count: number, keep: number): InstanceBlock | null => {
  const p = c.data.p_pos as Uint16Array | undefined
  if (!p || first < 0 || keep <= 0) return null
  const rs = c.data.p_rs as Uint16Array
  const col = c.data.p_col as Uint8Array
  const [x0, y0] = c.head.origin as [number, number]
  const [from, to] = groupRange(p, group)
  const pick: number[] = []
  for (let i = from; i < to; i++) {
    const kind = (p[i * 4 + 3] & 255) - first
    if (kind < 0 || kind >= count) continue
    // 자리에서 뽑은 난수라 다시 받아도 같은 사람이 남는다
    const roll = Math.sin(p[i * 4] * 12.9898 + p[i * 4 + 2] * 78.233) * 43758.5453
    if (roll - Math.floor(roll) < keep) pick.push(i)
  }
  if (!pick.length) return null
  const b = emptyBlock(pick.length)
  pick.forEach((i, j) => {
    const o = j * 4
    const s = i * 4
    b.proto[j] = (p[s + 3] & 255) - first
    b.pos[o] = p[s] * STEP + BASE[0] + x0
    b.pos[o + 1] = p[s + 1] * STEP + BASE[1]
    b.pos[o + 2] = p[s + 2] * STEP + BASE[2] - y0
    b.pos[o + 3] = (rs[s] / 65535) * 2 * Math.PI
    b.scale[o] = rs[s + 1] * UNIT
    b.scale[o + 1] = rs[s + 2] * UNIT - RISE_BASE
    b.scale[o + 2] = rs[s + 3] * UNIT
    b.scale[o + 3] = NO_TILT
    b.color.set(col.subarray(s, s + 3), o)
  })
  return b
}
