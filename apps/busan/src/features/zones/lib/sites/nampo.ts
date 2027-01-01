import type { Material, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { Fn, faceDirection, float, mix, select, smoothstep, uint, vec3, type N } from '../../../../shared/tsl/tsl'
import { world } from '../../../../shared/tsl/world'
import { createGroundMaterial } from '../ground-material'
import { normalWorldGeometry, property } from '../nodes'
import { createPaverMaterial } from '../paver-material'
import { createPictureMaterial } from '../picture-material'
import { createRoadMaterial } from '../road-material'
import type { SiteModule } from '../sites'
import { createSlabMaterial } from '../slab-material'
import { StreetMirror } from '../street-mirror'
import { zoneAttributes } from '../vertex'
import type { ZoneLight } from '../zone-light'
import type { ZoneInfo } from '../zone-view'

/** 지평선 그림이 덮는 상자 [서, 남, 동, 북]. zones/nampo.py의 horizon()과 같다 */
const BOX: [number, number, number, number] = [-4524, -2199, -3976, -1651]

let mirror: StreetMirror | null = null
/** 재질 둘이 함께 쓰는 지평선 그림. 구역을 다시 만들면 빛(light)이 바뀌므로 새로 받는다 */
let owner: ZoneLight | null = null
const mirrorOf = (light: ZoneLight) => {
  if (!mirror || owner !== light) mirror = new StreetMirror('zones/nampo/horizon.webp', BOX, light)
  owner = light
  return mirror
}

/** 비스듬히 본 간판은 길 끝의 하늘을 되비춰 색이 바랜다. 이 막이 없으면 거리의 간판이 모두 새것처럼 진하다. */
const sheen = (m: Material, light: ZoneLight): Material => {
  const g = m as MeshPhysicalNodeMaterial
  const n = vec3(normalWorldGeometry).mul(faceDirection)
  const sign = select(zoneAttributes().kind.equal(uint(0)), float(1), float(0))
  g.emissiveNode = (g.emissiveNode as unknown as N).add(mirrorOf(light).seen(n, float(0.38), float(0.04)).mul(sign)) as never
  return m
}

/**
 * 좁은 거리의 바닥을 밝힌다. 하늘빛 부피는 방향이 셋뿐이라 바닥이 머리 위의 어두운 천정만 본다고 여기는데,
 * 실제로는 길 양 끝의 밝은 하늘도 비스듬히 든다. 원본과 견주면 좁을수록 모자라고 트인 부두에서는 맞는다.
 * 한낮의 바닥은 해가 밝히므로 반만 올린다.
 */
const lift = (m: Material, k: number): Material => {
  const g = m as MeshPhysicalNodeMaterial
  const base = g.colorNode as unknown as N
  g.colorNode = Fn(() => {
    const c = vec3(base).toVar()
    // zone-light가 색 노드에서 먼저 구해 둔 (평균, 방향)이다
    const f = property('vec4', 'zoneField')
    const narrow = smoothstep(0.55, 0.8, f.x.add(f.z.mul(2 / 3))).oneMinus()
    return c.mul(mix(float(1), float(k), narrow.mul(world.noon.mul(0.5).oneMinus())))
  })() as never
  return m
}

/** 남포 구역에만 있는 것. 쓸 수 있는 갈고리는 docs/web/zones.md. */
export const site: SiteModule = {
  materials: {
    pic: (p) => {
      if (!p.pictures) throw new Error('남포의 간판 그림이 없음')
      return sheen(createPictureMaterial(p.pictures, p.light, p.sign), p.light)
    },
    slab: (p) => lift(createSlabMaterial(p.surfaces, p.light, mirrorOf(p.light)), 1.45),
    road2: (p) => lift(createRoadMaterial(p.surfaces, p.light, true), 1.85),
    paver: (p) => lift(createPaverMaterial(p.surfaces, p.light), 1.25),
    ground: (p) => lift(createGroundMaterial(p.surfaces, p.light), 1.4),
  },
  dress({ info }) {
    const box = (info as ZoneInfo & { horizon?: number[] }).horizon
    if (box && box.some((v, i) => v !== BOX[i])) console.error('남포의 지평선 그림이 다른 상자로 구워졌다', box)
    const own = mirror
    return { busy: () => !!own?.busy }
  },
}
