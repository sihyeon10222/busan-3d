import type { Material, Mesh } from 'three/webgpu'
import type { CreateFeature } from '../../shared/lib/feature'
import { loadJson } from '../../shared/lib/loader'
import { createCurtainMaterial, createFoamMaterial, createGlassMaterial } from './lib/glass-materials'
import { LandmarkSet, type ModelIndex } from './lib/landmark-set'
import { createLightPoints, type LightPoint } from './lib/light-points'
import { nightClock } from '../../shared/tsl/bridge-show'
import { createRockMaterial } from './lib/rock-material'
import { updateScreenScale } from './lib/screen-scale'
import { createSurfaceMaterial, createThinMaterial } from './lib/surface-material'
import { world } from '../../shared/tsl/world'

/** 광안대교와 랜드마크. 타일에서 이 건물들을 이미 뺐으므로 목록의 모델은 하나도 빠지면 안 된다. */
export const create: CreateFeature = async (ctx) => {
  const index = await loadJson<{ models: ModelIndex[]; lights: LightPoint[] }>('landmarks/index.json')
  const set = new LandmarkSet(
    index.models,
    {
      curtain: createCurtainMaterial(),
      surface: createSurfaceMaterial(),
      glass: createGlassMaterial(),
      foam: createFoamMaterial(nightClock),
      rock: createRockMaterial(nightClock),
      thinNear: createThinMaterial(true),
      thinFar: createThinMaterial(false),
    },
    ctx.quality.distance,
  )
  ctx.scene.add(set.group)
  ctx.onTile((_id, _lod, _data, root) => {
    if (set.hasFacade) return
    root.traverse((o) => {
      const m = (o as Mesh).material as Material | undefined
      if (m?.name === 'facade') set.useFacade(m)
    })
  })
  // 처음 볼 것을 여기서 부르기 시작해야 첫 화면이 그것을 기다린다
  set.update(ctx.camera)
  const lights = createLightPoints(index.lights, nightClock)
  ctx.scene.add(lights)
  return {
    name: 'landmarks',
    busy: () => set.busy,
    update: (dt) => {
      nightClock.value += dt
      updateScreenScale(ctx.renderer, ctx.camera)
      set.update(ctx.camera)
      lights.visible = world.night.value > 0.01
    },
  }
}
