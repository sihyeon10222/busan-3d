import type { FlyControls } from '../features/engine'
import type { Container } from '../shared/lib/container'

type Shore = NonNullable<FlyControls['shore']>

/** 자료가 덮는 도시의 반쪽 너비(m) */
const HALF = 9000
/** 거리를 적어 두지 않은 블록의 값(m). 물가에서 22m 넘게 떨어진 곳이다 */
const DEEP = 32

/** scripts/web/bake_walk.py가 타일 지면에서 잰 물가. 좌표는 three 세계 좌표(북이 -z). */
export const createShore = (c: Container): Shore => {
  const { blocks, side, cell } = c.head as unknown as { blocks: number; side: number; cell: number }
  const index = c.data.index as Uint16Array
  const far = c.data.d as Uint8Array
  const high = c.data.h as Uint16Array
  const last = blocks * side - 1

  /** 네 칸을 섞는다. read(블록 번호, 블록 안의 자리) */
  const sample = (x: number, z: number, read: (id: number, at: number) => number) => {
    const u = Math.min(last - 1e-3, Math.max(0, (x + HALF) / cell - 0.5))
    const v = Math.min(last - 1e-3, Math.max(0, (z + HALF) / cell - 0.5))
    const i = Math.floor(v)
    const j = Math.floor(u)
    const at = (r: number, q: number) => read(index[Math.floor(r / side) * blocks + Math.floor(q / side)], (r % side) * side + (q % side))
    const [a, b] = [u - j, v - i]
    return (at(i, j) * (1 - a) + at(i, j + 1) * a) * (1 - b) + (at(i + 1, j) * (1 - a) + at(i + 1, j + 1) * a) * b
  }
  const distance = (x: number, z: number) => sample(x, z, (id, at) => (id < 2 ? (id ? DEEP : -DEEP) : far[(id - 2) * side * side + at] / 4 - 32))

  return {
    distance,
    height(x, z, terrain) {
      const d = distance(x, z)
      if (d <= -14) return terrain
      const h = sample(x, z, (id, at) => (id < 2 ? terrain : high[(id - 2) * side * side + at] / 100 - 20))
      const t = Math.min(1, (d + 14) / 6)
      return terrain + (h - terrain) * t * t * (3 - 2 * t)
    },
  }
}
