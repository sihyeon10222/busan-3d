import type { Container } from '../../../shared/lib/container'
import type { Pixels } from '../../../shared/lib/loader'
import type { Gain } from './sheets'

/** 방의 평균이 아주 작을 때 몫이 터무니없이 커지지 않게 막는 위쪽 끝 */
const MOST = 4
/** 벽면에서 이만큼(m) 안에 있어야 그 벽에 걸린 것으로 본다 */
const NEAR = 0.1
/** 평균을 쓰는 것의 옆면이 받는 몫(materials.ts의 meanOf) */
const SIDE = 0.75

/**
 * 벽에 건 것(안내판, 게시판, 번호판)이 그 자리의 벽만큼 밝도록, 구운 빛 지도에서 그 벽의 값을 읽어 방의 평균에 견준 몫을 돌려준다.
 * 방의 평균만 쓰면 등 가까운 복도 벽에서는 흰 판이 벽보다 어둡다(벽은 평균의 1.2배, 평균을 쓰는 옆면은 0.75배를 받는다).
 */
export const createWallLight = (c: Container, px: Pixels, scale: number[], means: Record<string, number[]>) => {
  // 빛 지도가 있는 선 벽의 삼각형만 모은다. 방마다 따로 담고, 하나에 꼭짓점 셋의 x, y, z, u, v(15개)다. 층의 꼭짓점 전체를 붙들지 않게 옮겨 적는다
  let walls: Map<number, number[]> | null = null
  let image: Pixels['pixels'] | null = px.pixels
  const [wide, high] = [px.width, px.height]
  const [pos, uv, mat, idx] = ['pos', 'uv1', 'mat', 'idx'].map((k) => c.data[`i_${k}`])
  if (pos && uv && mat && idx) {
    walls = new Map()
    for (let i = 0; i < idx.length; i += 3) {
      const [p, q, r] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3]
      if (mat[idx[i] * 4 + 2] !== 1) continue
      const up = (pos[q + 2] - pos[p + 2]) * (pos[r] - pos[p]) - (pos[q] - pos[p]) * (pos[r + 2] - pos[p + 2])
      if (Math.abs(up) > 1e-4) continue
      const room = mat[idx[i] * 4 + 1]
      let keep = walls.get(room)
      if (!keep) walls.set(room, (keep = []))
      for (let k = 0; k < 3; k++) {
        const v = idx[i + k]
        keep.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], uv[v * 2] / 65535, uv[v * 2 + 1] / 65535)
      }
    }
  }
  const known = new Map<string, Gain | undefined>()
  const a = [0, 0, 0]
  const b = [0, 0, 0]
  const d = [0, 0, 0]
  /** 한 점의 구운 빛. 벽이 없으면 null */
  const sample = (w: number[], x: number, y: number, z: number, yaw: number) => {
    // 벽을 따르는 축과 벽 속을 보는 축
    const [c0, s0] = [Math.cos(yaw), Math.sin(yaw)]
    const put = (o: number[], i: number) => {
      const [dx, dz] = [w[i] - x, w[i + 2] - z]
      o[0] = dx * s0 + dz * c0
      o[1] = w[i + 1] - y
      o[2] = dx * c0 - dz * s0
      return Math.abs(o[2]) <= NEAR
    }
    for (let i = 0; i < w.length; i += 15) {
      if (!put(a, i) || !put(b, i + 5) || !put(d, i + 10)) continue
      const area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1])
      if (Math.abs(area) < 1e-6) continue
      const v = (-a[0] * (d[1] - a[1]) + (d[0] - a[0]) * a[1]) / area
      const t = (-(b[0] - a[0]) * a[1] + a[0] * (b[1] - a[1])) / area
      if (v < 0 || t < 0 || v + t > 1) continue
      const mix = (j: number) => w[i + 3 + j] * (1 - v - t) + w[i + 8 + j] * v + w[i + 13 + j] * t
      const o = (Math.min(high - 1, Math.floor(mix(1) * high)) * wide + Math.min(wide - 1, Math.floor(mix(0) * wide))) * 4
      return scale.map((k, j) => (image![o + j] / 255) ** 2 * k)
    }
    return null
  }
  return {
    /** 방 번호와 벽의 점(건물 원점 기준). yaw = 벽 속을 보는 쪽. 벽에서 떨어져 있으면 undefined */
    at(room: number, x: number, y: number, z: number, yaw: number): Gain | undefined {
      if (!walls) return undefined
      // 한 판에 붙은 글자들은 같은 값을 나눠 쓴다
      const key = [room, Math.round(x * 3), Math.round(y * 3), Math.round(z * 3), Math.round(yaw * 9)].join()
      if (known.has(key)) return known.get(key)
      const list = walls.get(room)
      const v = list ? sample(list, x, y, z, yaw) : null
      const mean = means[room]
      const gain = v && mean ? (v.map((q, j) => (mean[j] > 1e-5 ? Math.min(MOST, q / (mean[j] * SIDE)) : 1)) as Gain) : undefined
      known.set(key, gain)
      return gain
    },
    /** 층을 다 세운 뒤에는 꼭짓점과 그림을 붙들고 있지 않게 버린다 */
    drop() {
      walls = null
      image = null
      known.clear()
    },
  }
}
