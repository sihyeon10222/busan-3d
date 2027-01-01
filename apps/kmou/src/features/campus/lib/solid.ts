import { slide } from './walk'

/** 벽 선분을 찾는 격자의 칸(m) */
const CELL = 32

/**
 * 방을 짓지 않은 건물의 외벽. 걷는 사람이 건물을 뚫고 지나가지 못하게 한다.
 * 선분이 수천 개라 격자에 나눠 담고, 걸음 둘레의 칸에 든 것만 본다.
 */
export const createSolid = (segs: Float32Array, body: number) => {
  const grid = new Map<number, number[]>()
  const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096)
  for (let s = 0; s < segs.length; s += 4) {
    const i0 = Math.floor(Math.min(segs[s], segs[s + 2]) / CELL)
    const i1 = Math.floor(Math.max(segs[s], segs[s + 2]) / CELL)
    const j0 = Math.floor(Math.min(segs[s + 1], segs[s + 3]) / CELL)
    const j1 = Math.floor(Math.max(segs[s + 1], segs[s + 3]) / CELL)
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = key(i, j)
        const list = grid.get(k)
        if (list) list.push(s)
        else grid.set(k, [s])
      }
  }
  const near = new Float32Array(4 * 256)
  /** 걸음을 벽 앞에서 멈추고 벽을 따라 미끄러뜨린다. 반환: 설 자리의 x, z */
  return (fx: number, fz: number, x: number, z: number): [number, number] => {
    const i = Math.floor(x / CELL)
    const j = Math.floor(z / CELL)
    let n = 0
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const s of grid.get(key(a, b)) ?? []) {
          if (n >= near.length) break
          near.set(segs.subarray(s, s + 4), n)
          n += 4
        }
    return n ? slide(near.subarray(0, n), fx, fz, x, z, body) : [x, z]
  }
}
