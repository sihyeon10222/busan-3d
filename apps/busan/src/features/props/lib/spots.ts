import type { Material } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { heightOn } from '../../../shared/lib/height-on'
import { InstanceField, NO_TILT, type Proto } from '../../../shared/scene/instance-field'
import { toProto } from './draw-distance'
import { Gondolas } from './gondolas'
import { isPerson, readAssets, type PropAssets, type PropInfo } from './prop-assets'
import type { Rope } from './rope-line'
import { emptyBlock } from './tile-points'

interface SpotInfo extends PropInfo {
  /** 단계마다 그리는 거리(m). 0이면 끝까지 */
  until: number[]
  /** 앞의 몇 단계가 그림자를 드리우는지 */
  cast: number
}

/**
 * 단계마다 [형상 번호, 그리는 거리]. small은 거리의 살림처럼 기기 단계가 줄이는 것이라 scale을 곱하고, 0은 끝까지로 바꾼다.
 * coarse면 가장 고운 형상을 빼고 다음 것을 코앞까지 쓴다(휴대폰의 메모리와 삼각형).
 */
export const spotLods = (until: number[], small: boolean, scale: number, coarse: boolean): [number, number][] =>
  until.map((d, i): [number, number] => [i, d ? d * (small ? scale : 1) : 1e6]).slice(coarse && until.length > 1 ? 1 : 0)

/**
 * 장소마다 놓는 알아볼 만한 구조물(바위섬, 등대, 해상 케이블카, 산책로)과 공원의 살림. scripts/web/export_spots.py가 굽는다.
 * level 1이면 산책로와 살림을 빼고 구조물만 성긴 형상으로 둔다. crag는 바위섬의 재질이다(없으면 다른 부품과 같은 재질).
 * 2천 개가 안 되어 타일 단계와 상관없이 늘 들고 있는다. 사람과 의자 같은 원형은 도시의 부품(assets) 것을 나눠 쓴다.
 */
export const createSpots = (bin: Container, assets: PropAssets, material: Material, scale: number, level: number, crag: Material | null) => {
  const own = readAssets(bin)
  const names = bin.head.list as string[]
  const small = new Set(bin.head.small as string[])
  const paths = new Set(bin.head.paths as string[])
  const coarse = level < 2
  const protos: Proto[] = []
  const at = names.map((name) => {
    if ((small.has(name) && scale <= 0) || (level < 2 && (small.has(name) || paths.has(name)))) return -1
    const info = own.info[name] as SpotInfo | undefined
    if (!info && !assets.info[name]) return -1
    if (!info) return protos.push(toProto(assets, name, undefined, small.has(name) ? scale : 1)) - 1
    const steps = spotLods(info.until, small.has(name), scale, coarse)
    const reach = info.until.at(-1) ? steps.at(-1)![1] : 0
    const lods = steps.map(([i, until]) => ({
      geometry: own.geometry(name, i, reach),
      until,
      cast: i < info.cast,
      material: (name.startsWith('islet') && crag) || undefined,
    }))
    return protos.push({ name, radius: own.radius(name), lods }) - 1
  })
  const field = new InstanceField(protos, material, 125)
  field.group.name = 'spots'
  const pos = bin.data.i_pos as Float32Array
  const scl = bin.data.i_scl as Float32Array
  const col = bin.data.i_col as Uint8Array
  const pick: number[] = []
  // 사람은 걷게 하려고 따로 넘긴다(walkers.ts)
  const people: { name: string; x: number; y: number; z: number; yaw: number }[] = []
  for (let i = 0; i < pos.length / 4; i++) {
    const name = names[scl[i * 4 + 3]]
    if (at[scl[i * 4 + 3]] < 0) continue
    if (isPerson(name)) people.push({ name, x: pos[i * 4], y: pos[i * 4 + 1], z: pos[i * 4 + 2], yaw: pos[i * 4 + 3] })
    else pick.push(i)
  }
  const b = emptyBlock(pick.length)
  pick.forEach((i, j) => {
    b.proto[j] = at[scl[i * 4 + 3]]
    b.pos.set(pos.subarray(i * 4, i * 4 + 4), j * 4)
    b.scale.set([scl[i * 4], scl[i * 4 + 1], scl[i * 4 + 2], NO_TILT], j * 4)
    b.color.set(col.subarray(i * 4, i * 4 + 3), j * 4)
  })
  field.add('spots', b)
  const ropes = (bin.head.ropes as Rope[] | undefined) ?? []
  const gondolas = ropes.length && own.info.gondola ? new Gondolas(ropes, own.geometry('gondola', 0, 0)) : null
  /** 산책로 형상의 (x, z) 위의 윗면 높이. 그 자리에 없거나 y에서 1m 넘게 다르면 null */
  const slabs = names.flatMap((name, k) => {
    if (!paths.has(name) || at[k] < 0) return []
    const { lo, hi } = own.info[name]
    const g = own.geometry(name, 0, (own.info[name] as SpotInfo).until.at(-1) ?? 0)
    const [p, n] = [g.attributes.position.array, g.index!.array]
    const out: { x: number; y: number; z: number; lo: number[]; hi: number[]; p: ArrayLike<number>; n: ArrayLike<number> }[] = []
    for (let i = 0; i < pos.length / 4; i++) if (scl[i * 4 + 3] === k) out.push({ x: pos[i * 4], y: pos[i * 4 + 1], z: pos[i * 4 + 2], lo, hi, p, n })
    return out
  })
  const top = (x: number, y: number, z: number): number | null => {
    let best: number | null = null
    for (const s of slabs) {
      const [u, w] = [x - s.x, z - s.z]
      if (u < s.lo[0] || u > s.hi[0] || w < s.lo[2] || w > s.hi[2]) continue
      const v = (i: number) => [s.p[i * 3], s.p[i * 3 + 1], s.p[i * 3 + 2]]
      for (let t = 0; t < s.n.length; t += 3) {
        const h = heightOn(v(s.n[t]), v(s.n[t + 1]), v(s.n[t + 2]), u, w)
        if (h !== null && Math.abs(h + s.y - y) < 1 && (best === null || h + s.y > best)) best = h + s.y
      }
    }
    return best
  }
  return { field, gondolas, people, top, hide: bin.head.hide as [number, number, number][] }
}
