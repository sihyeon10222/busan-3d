import { DoubleSide, MeshPhysicalNodeMaterial, type DataArrayTexture } from 'three/webgpu'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  attribute,
  cameraPosition,
  float,
  max,
  mix,
  positionGeometry,
  saturate,
  select,
  smoothstep,
  transformNormalToView,
  varying,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { applyCityLight } from './facade-material'
import type { GroundData } from './ground-data'
import { LITTER, LITTER_REACH } from './litter-patch'
import { yes } from './surface-common'
import { CLIFF } from './turf-ground'
import { readTurf, swayAt, turf } from './turf-material'

/**
 * 낙엽, 잔돌, 틈에서 난 잡초. 어디에 남는지는 땅의 분류와 거리에서 정한다: 낙엽은 풀밭과 담장 밑과 길가에 모이고,
 * 잡초는 벽이 바닥에 닿는 틈과 풀밭의 가장자리에, 잔돌은 흙과 부지에 흩어진다.
 */
export const createLitterMaterial = (colors: DataArrayTexture, data: GroundData, reach: number) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'litter'
  const f = readTurf(colors, data, positionGeometry.xz)
  const { root, ground, steep, cls } = f
  const off = attribute('offset', 'vec4')
  const own = off.w.mul(0.5).add(0.5)
  const kind = positionGeometry.y
  const is = (k: number) => kind.sub(k).abs().lessThan(0.5)
  const [leaf, stone, weed] = [is(LITTER.leaf), is(LITTER.stone), is(LITTER.weed)]
  const drift = maps.noise
    .sample(root.mul(0.21 / 4))
    .level(0)
    .toVar()

  const inside = f.natural.sub(0.5).mul(3).toVar()
  const grassy = yes(cls.greaterThan(4.5).and(cls.lessThan(8.5))).toVar()
  const byWall = smoothstep(0.05, 0.12, f.wall)
    .mul(smoothstep(0.9, 0.2, f.wall))
    .toVar()
  const byRoad = smoothstep(0.1, 0.2, f.road)
    .mul(smoothstep(1.1, 0.3, f.road))
    .toVar()
  const heap = smoothstep(0.42, 0.7, drift.y.mul(0.6).add(drift.z.mul(0.4))).toVar()
  const leaves = heap.mul(mix(max(byWall, byRoad).mul(0.9).add(0.05), float(0.55), grassy))
  const stones = max(yes(cls.equal(8)).mul(0.7), smoothstep(0.5, 0.75, drift.x).mul(max(byWall, byRoad).add(0.08)))
  // 벽 밑의 틈은 10~20cm 안쪽뿐이다. 거리 그림이 1m 화소라 그 안을 가늘게 고른다
  const crack = smoothstep(0.02, 0.07, f.wall).mul(smoothstep(0.34, 0.2, f.wall))
  const rim = grassy.mul(smoothstep(0.02, 0.12, inside)).mul(smoothstep(0.75, 0.25, inside))
  const weeds = max(crack.mul(smoothstep(0.4, 0.6, drift.x)), rim.mul(smoothstep(0.45, 0.65, drift.z)))
  const chance = select(leaf, leaves, select(stone, stones, weeds))

  const eye = cameraPosition.sub(vec3(root.x, ground, root.y)).toVar()
  const d = eye.length().toVar()
  const gone = smoothstep(reach * 0.6, reach, d.div(turf.reach))
  // 길 위와 물가의 모래, 축대에는 두지 않는다
  const room = f.past
    .mul(yes(f.road.greaterThan(0.1)))
    .mul(f.sand.oneMinus())
    .mul(yes(steep.lessThan(CLIFF - 0.2)))
  const size = yes(own.lessThan(chance.mul(room)))
    .mul(saturate(gone.oneMinus().mul(3)))
    .toVar()
  const at = off.xyz.mul(LITTER_REACH).mul(size).toVar()
  const place = (clock: N): N => {
    const s = swayAt(clock, root, at.y).mul(yes(weed))
    return vec3(root.x.add(at.x).add(s), ground.add(at.y).add(0.004), root.y.add(at.z).add(s.mul(0.6)))
  }
  m.positionNode = movedPosition(place(turf.now), place(turf.before))

  const out = off.xyz.mul(LITTER_REACH).toVar()
  const n = varying(
    select(
      leaf,
      vec3(out.x.mul(4), 1, out.z.mul(4)),
      select(stone, vec3(out.x, out.length().mul(0.8), out.z), vec3(out.x.mul(3), 0.5, out.z.mul(3))),
    ).normalize(),
  )
  const roll = own.mul(37.7).add(root.x.mul(3.1)).fract().toVar()
  const fallen = select(roll.lessThan(0.5), vec3(0.12, 0.068, 0.034), select(roll.lessThan(0.8), vec3(0.21, 0.135, 0.052), vec3(0.085, 0.082, 0.032)))
  const pebble = mix(vec3(0.1, 0.095, 0.088), vec3(0.25, 0.24, 0.22), roll)
  const green = mix(vec3(0.045, 0.078, 0.022), vec3(0.11, 0.13, 0.045), roll).mul(mix(float(0.45), float(1.15), saturate(out.y.mul(12))))
  const c = varying(select(leaf, fallen, select(stone, pebble, green))).toVar('litterColor')
  m.colorNode = c
  m.roughnessNode = float(0.8)
  m.specularIntensityNode = float(0.2)
  m.normalNode = transformNormalToView(n)
  applyCityLight(m, c)
  return m
}
