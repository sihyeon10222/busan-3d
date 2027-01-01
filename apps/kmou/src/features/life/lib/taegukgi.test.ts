import { describe, expect, it } from 'vitest'
import { colorAt, paintTaegukgi } from './taegukgi'

const name = (c: readonly number[]) => (c[0] > 250 && c[2] > 250 ? '흰' : c[0] > 150 ? '빨강' : c[2] > 100 ? '파랑' : '검정')
/** 모서리로 가는 대각선을 따라 가운데에서 d만큼 간 자리. side = 그 옆으로 비킨 거리 */
const along = (sx: number, sy: number, d: number, side = 0) => {
  const l = Math.hypot(3, 2)
  const dx = (3 / l) * sx
  const dy = (2 / l) * sy
  return name(colorAt(dx * d - dy * side, dy * d + dx * side))
}

describe('태극기', () => {
  it('태극은 위가 빨강, 아래가 파랑이고 지름이 세로의 반이다', () => {
    expect(name(colorAt(0, 0.45))).toBe('빨강')
    expect(name(colorAt(0, -0.45))).toBe('파랑')
    expect(name(colorAt(-0.25 * (3 / 3.6056), 0.25 * (2 / 3.6056)))).toBe('빨강')
    expect(name(colorAt(0.25 * (3 / 3.6056), -0.25 * (2 / 3.6056)))).toBe('파랑')
    expect(name(colorAt(0, 0.51))).toBe('흰')
    expect(name(colorAt(0.51, 0))).toBe('흰')
  })

  it('네 괘가 제자리에 있다: 건(깃대 위), 감(바깥 위), 리(깃대 아래), 곤(바깥 아래)', () => {
    /** 태극에서 먼 효부터 가운데가 이어졌는지 */
    const bars = (sx: number, sy: number) => [1.0417, 0.9167, 0.7917].map((d) => along(sx, sy, d) === '검정')
    expect(bars(-1, 1)).toEqual([true, true, true])
    expect(bars(1, 1)).toEqual([false, true, false])
    expect(bars(-1, -1)).toEqual([true, false, true])
    expect(bars(1, -1)).toEqual([false, false, false])
  })

  it('괘의 크기와 틈이 비율대로다', () => {
    // 태극의 가장자리에서 지름의 1/4까지는 비어 있고, 괘의 너비는 1/3, 길이는 1/2이다
    expect(along(-1, 1, 0.74)).toBe('흰')
    expect(along(-1, 1, 0.76)).toBe('검정')
    expect(along(-1, 1, 0.75 + 0.1)).toBe('흰')
    expect(along(-1, 1, 0.75 + 1 / 3 + 0.01)).toBe('흰')
    expect(along(-1, 1, 0.9167, 0.24)).toBe('검정')
    expect(along(-1, 1, 0.9167, 0.26)).toBe('흰')
  })

  it('그림의 가로와 세로가 3 : 2다', () => {
    const p = paintTaegukgi(60)
    expect(p.height).toBe(40)
    expect(p.pixels.length).toBe(60 * 40 * 4)
  })
})
