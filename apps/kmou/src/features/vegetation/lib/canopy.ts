import type { Foliage } from '../../../shared/lib/feature'
import { AREA_SIZE } from '../../../shared/tsl/world'

const CELL = 8
/** 이보다 먼 나무의 잎 소리는 들리지 않는다(m) */
const REACH = 56
/** 잎이 우거진 높이(땅에서 m) */
const CROWN = 4

/** 나무가 어디에 얼마나 많은지. 칸마다 그루 수만 세어 두고, 둘레를 네 방향으로 묶어 답한다(잎 소리가 읽는다) */
export const createCanopy = (groundAt: (x: number, z: number) => number) => {
  const side = AREA_SIZE / CELL
  const count = new Uint8Array(side * side)
  const to = (v: number) => Math.floor((v + AREA_SIZE / 2) / CELL)
  return {
    /** 나무들의 자리(x, y, z, 회전)를 더한다 */
    add(pos: Float32Array) {
      for (let i = 0; i < pos.length; i += 4) {
        const u = to(pos[i])
        const v = to(pos[i + 2])
        if (u >= 0 && v >= 0 && u < side && v < side) count[v * side + u] = Math.min(255, count[v * side + u] + 1)
      }
    },
    around(eye: { x: number; y: number; z: number }): Foliage[] {
      const n = Math.ceil(REACH / CELL)
      const u0 = to(eye.x)
      const v0 = to(eye.z)
      const up = eye.y - groundAt(eye.x, eye.z) - CROWN
      const sum = [0, 1, 2, 3].map(() => ({ w: 0, x: 0, z: 0 }))
      for (let v = Math.max(0, v0 - n); v <= Math.min(side - 1, v0 + n); v++)
        for (let u = Math.max(0, u0 - n); u <= Math.min(side - 1, u0 + n); u++) {
          const k = count[v * side + u]
          if (!k) continue
          const x = (u + 0.5) * CELL - AREA_SIZE / 2
          const z = (v + 0.5) * CELL - AREA_SIZE / 2
          const d2 = (x - eye.x) ** 2 + (z - eye.z) ** 2 + up * up
          if (d2 > REACH * REACH) continue
          // 끝에서 0으로 닿게 해, 칸이 드나들 때 소리가 튀지 않는다
          const w = (k / (1 + d2 / 120)) * (1 - d2 / (REACH * REACH))
          const s = sum[(x > eye.x ? 0 : 2) + (z > eye.z ? 1 : 0)]
          s.w += w
          s.x += x * w
          s.z += z * w
        }
      return sum.map((s) => {
        if (!s.w) return { x: eye.x, y: eye.y, z: eye.z, amount: 0 }
        const x = s.x / s.w
        const z = s.z / s.w
        return { x, y: groundAt(x, z) + CROWN, z, amount: 1 - Math.exp(-s.w / 5) }
      })
    },
  }
}
