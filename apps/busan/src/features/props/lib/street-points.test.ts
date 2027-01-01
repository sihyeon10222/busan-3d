import { describe, expect, it } from 'vitest'
import type { Container } from '../../../shared/lib/container'
import { decodeSpans, decodeWalkers, groupRange } from './street-points'
import { BASE, STEP } from './tile-points'

/** 점 한 줄: [묶음, 종류, x, y, z(양자화 값), 회전(0~65535), 배율 셋(1/256), 색 셋] */
type Row = [number, number, number, number, number, number, number, number, number, number, number, number]

const tile = (rows: Row[]): Container =>
  ({
    head: { origin: [1000, 2000] },
    data: {
      p_pos: Uint16Array.from(rows.flatMap((r) => [r[2], r[3], r[4], (r[0] << 8) | r[1]])),
      p_rs: Uint16Array.from(rows.flatMap((r) => [r[5], r[6], r[7], r[8]])),
      p_col: Uint8Array.from(rows.flatMap((r) => [r[9], r[10], r[11], 4])),
    },
  }) as unknown as Container

describe('거리의 점', () => {
  it('묶음의 범위를 찾는다', () => {
    const c = tile([
      [2, 0, 0, 0, 0, 0, 256, 256, 256, 0, 0, 0],
      [3, 10, 0, 0, 0, 0, 256, 256, 256, 0, 0, 0],
      [3, 11, 0, 0, 0, 0, 256, 256, 256, 0, 0, 0],
      [4, 1, 0, 0, 0, 0, 256, 256, 256, 0, 0, 0],
    ])
    expect(groupRange(c.data.p_pos as Uint16Array, 3)).toEqual([1, 3])
    expect(groupRange(c.data.p_pos as Uint16Array, 5)).toEqual([4, 4])
  })

  it('경간의 다른 끝은 방위와 길이, 높이 차로 정해진다', () => {
    // 북쪽(90도)으로 30m, 1.5m 올라가고 0.5m 처진다. 통신선 6가닥, 고압선 있음
    const c = tile([[3, 10, 5000, 3500, 20000, 65535 / 4, 30 * 256, (100 + 1.5) * 256, 0.5 * 256, 6, 1, 99]])
    const [s] = decodeSpans(c, 3, 10, 11)
    expect(s.a).toEqual([5000 * STEP, 3500 * STEP, 20000 * STEP])
    expect(s.b[0]).toBeCloseTo(s.a[0], 2)
    expect(s.b[1]).toBeCloseTo(s.a[1] + 1.5, 3)
    expect(s.b[2]).toBeCloseTo(s.a[2] - 30, 2)
    expect(s).toMatchObject({ sag: 0.5, comm: 6, high: true, seed: 99, drop: false })
  })

  it('새 종류가 없는 타일에서는 경간이 없다', () => {
    const c = tile([[3, 3, 0, 0, 0, 0, 256, 256, 256, 0, 0, 0]])
    expect(decodeSpans(c, 3, 10, 11)).toEqual([])
    expect(decodeSpans(c, 3, -1, -1)).toEqual([])
  })

  it('걷는 사람은 세계 좌표의 시작점과 구간 길이, 높이 차, 속도를 싣는다', () => {
    const c = tile([
      [4, 29, 5000, 3500, 20000, 0, 24 * 256, (100 - 2) * 256, 1.25 * 256, 10, 20, 30],
      [4, 3, 5000, 3500, 20000, 0, 256, 256, 256, 0, 0, 0],
    ])
    const b = decodeWalkers(c, 4, 29, 8, 1)!
    expect(b.count).toBe(1)
    expect(b.pos[0]).toBeCloseTo(5000 * STEP + BASE[0] + 1000, 3)
    expect(b.pos[2]).toBeCloseTo(20000 * STEP + BASE[2] - 2000, 3)
    expect([...b.scale.slice(0, 3)]).toEqual([24, -2, 1.25])
    expect([...b.color.slice(0, 3)]).toEqual([10, 20, 30])
  })

  it('남기는 몫이 0이면 아무도 없다', () => {
    const c = tile([[4, 29, 5000, 3500, 20000, 0, 24 * 256, 100 * 256, 256, 0, 0, 0]])
    expect(decodeWalkers(c, 4, 29, 8, 0)).toBeNull()
  })
})
