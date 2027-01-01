import type { Material, Texture } from 'three/webgpu'
import { createCliffMaterial } from './cliff-material'
import { createDecalMaterial } from './decal-material'
import { createDeckMaterial } from './deck-material'
import { createGlassMaterial } from './glass-material'
import { createGroundMaterial } from './ground-material'
import { createLawnMaterial } from './lawn-material'
import { createParkMaterial, createTideMaterial } from './park-material'
import { createPaverMaterial } from './paver-material'
import { createPictureMaterial, type SignLook } from './picture-material'
import { createPlainMaterial } from './plain-material'
import { createRoadMaterial } from './road-material'
import { createSandMaterial } from './sand-material'
import { createSettMaterial } from './sett-material'
import { createSlabMaterial } from './slab-material'
import type { Surfaces } from './surfaces'
import { createWallMaterial } from './wall-material'
import type { ZoneLight } from './zone-light'

/** 재질을 만드는 데 필요한 것 */
export interface Paints {
  surfaces: Surfaces
  light: ZoneLight
  pictures: { base: Texture; mask: Texture } | null
  sign: SignLook | null
}

export type Maker = (p: Paints) => Material

/**
 * 그리기 묶음(scripts/web/zone_names.py의 group) -> 재질. 그 구역의 자료에 묶음이 있을 때만 만든다.
 * 구역 하나에만 있는 묶음은 여기 더하지 말고 sites/<구역>.ts의 materials에 둔다.
 */
const MAKERS: Record<string, Maker> = {
  wall: (p) => createWallMaterial(p.surfaces, p.light),
  plain: (p) => createPlainMaterial(p.surfaces, p.light),
  gloss: (p) => createPlainMaterial(p.surfaces, p.light, true),
  pic: (p) => {
    if (!p.pictures) throw new Error('그림이 없는 구역에 그림 묶음이 있음')
    return createPictureMaterial(p.pictures, p.light, p.sign)
  },
  glass: (p) => createGlassMaterial(p.light),
  decal: (p) => createDecalMaterial(p.surfaces, p.light),
  road: (p) => createRoadMaterial(p.surfaces, p.light),
  road2: (p) => createRoadMaterial(p.surfaces, p.light, true),
  paver: (p) => createPaverMaterial(p.surfaces, p.light),
  ground: (p) => createGroundMaterial(p.surfaces, p.light),
  sand: (p) => createSandMaterial(p.surfaces, p.light),
  sett: (p) => createSettMaterial(p.surfaces, p.light),
  slab: (p) => createSlabMaterial(p.surfaces, p.light),
  lawn: (p) => createLawnMaterial(p.surfaces, p.light),
  park: (p) => createParkMaterial(p.surfaces, p.light),
  tide: (p) => createTideMaterial(p.surfaces, p.light),
  cliff: (p) => createCliffMaterial(p.surfaces, p.light),
  deck: (p) => createDeckMaterial(p.surfaces, p.light),
}
/** 이름만 다르고 같은 재질을 쓰는 묶음 */
const SAME: Record<string, string> = { solid: 'plain', fine: 'plain' }

/** 구역 하나의 재질 모음. 처음 찾을 때 만든다. */
export class MaterialShelf {
  private made = new Map<string, Material>()

  constructor(
    readonly paints: Paints,
    private own: Record<string, Maker> = {},
  ) {}

  get(group: string): Material {
    const key = SAME[group] ?? group
    let m = this.made.get(key)
    if (!m) {
      const make = this.own[key] ?? MAKERS[key]
      if (!make) throw new Error(`재질이 없는 묶음: ${group}`)
      m = make(this.paints)
      this.made.set(key, m)
    }
    return m
  }
}
