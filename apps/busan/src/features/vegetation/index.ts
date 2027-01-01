import type { Material, Mesh, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { zoneShown, type CreateFeature } from '../../shared/lib/feature'
import { device } from '../../shared/lib/device'
import { loadJson } from '../../shared/lib/loader'
import { createCanopyMaterial } from '../city'
import { clearStreet } from './lib/clearing-split'
import { Forest } from './lib/forest'
import { streetTrees } from './lib/street-trees'
import { loadTreeAssets } from './lib/tree-assets'
import { TreeField } from './lib/tree-field'
import { TreePits } from './lib/tree-pit'
import { forestLook, streetLook, treeView } from './lib/tree-view'

/** 가로수와 숲. 가까이는 나무 형상, 멀리는 방향별 그림, 그보다 먼 숲은 도시 기능의 덮개가 맡는다. */
export const create: CreateFeature = async (ctx) => {
  const [assets, forestIndex] = await Promise.all([loadTreeAssets(), loadJson<{ tiles: string[]; size: number }>('vegetation/forest.json')])
  const field = new TreeField(assets, ctx.quality.distance, device.trees.shape)
  ctx.scene.add(field.group)
  const forest = new Forest(
    new Set(forestIndex.tiles),
    forestIndex.size,
    assets.names,
    ctx.groundAt,
    field,
    ctx.quality.distance,
    [...ctx.clearings, ...ctx.walks],
    device.trees.brush,
  )
  const pits = device.trees.pits ? new TreePits(ctx.groundAt) : null
  if (pits) ctx.scene.add(pits.group)
  // 자료의 크기 그대로 견줘 볼 때 쓴다
  const varied = ctx.params.get('trees') !== 'even'
  const open = [...ctx.clearings.filter((c) => c.trees), ...ctx.walks]
  // 덮개는 나무가 서 있는 동안만 가까운 곳에서 내려앉는다. 이 기능을 끄면 산은 덮개로 남는다
  const canopy = createCanopyMaterial.handle
  if (canopy) {
    canopy.sink.value = 1
    canopy.reach.value = ctx.quality.distance
  }
  let farForest: Material | null = null
  ctx.onTile(
    (id, lod, data, root) => {
      if (lod !== 'a') {
        // 먼 타일(d)에는 덮개 형상이 없고, c의 빈 비탈에도 덤불의 그림이 닿지 않는다. 지면을 숲 색으로 칠한다
        for (const o of root.children as Mesh[]) {
          if (!canopy || (o.material as Material).name !== 'ground-far') continue
          o.material = farForest ??= canopy.paintFar(o.material as MeshPhysicalNodeMaterial)
        }
        if (lod === 'd') return
      }
      const s = clearStreet(streetTrees(id, data, assets.names, varied), open)
      if (!s) return
      field.add(`${id}_${lod}`, s.block)
      pits?.add(`${id}_${lod}`, s.pits)
    },
    (id, lod) => {
      field.remove(`${id}_${lod}`)
      pits?.remove(`${id}_${lod}`)
    },
  )
  const still = ctx.params.has('freeze')
  let frame = 0
  return {
    name: 'vegetation',
    update(dt) {
      const p = ctx.camera.position
      treeView.eye.value.copy(p)
      canopy?.eye.value.copy(p)
      treeView.frame.value = frame++ % 64
      // 화질 칸이 바뀌면 거리만 다시 잡는다
      field.setQuality(ctx.quality.distance)
      forest.setQuality(ctx.quality.distance)
      if (canopy) canopy.reach.value = ctx.quality.distance
      if (!still) treeView.time.value += dt
      for (const zone of forest.zones) forest.setZone(zone, zoneShown(ctx.scene, zone))
      // 처음에는 몰아서 심고, 날아다니는 동안에는 한 프레임에 3ms까지만 쓴다
      forest.update(p.x, p.z, frame < 200 ? 8 : 3)
      field.update(ctx.camera)
      pits?.update(ctx.camera, ctx.quality.distance)
    },
    busy: () => forest.busy,
    ...{ field, forest, view: treeView, look: streetLook, forestLook },
  }
}
