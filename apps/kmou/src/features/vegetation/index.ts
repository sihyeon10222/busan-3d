import { fillCanopy, type Leaf } from '../../shared/tsl/ground-map'
import { vec2 } from '../../shared/tsl/tsl'
import type { CreateFeature } from '../../shared/lib/feature'
import { loadBin } from '../../shared/lib/loader'
import { createCanopy } from './lib/canopy'
import { loadTreeAssets } from './lib/tree-assets'
import { NO_SHRUB, type TreeBlock } from './lib/tree-block'
import { TreeField } from './lib/tree-field'
import { treeView } from './lib/tree-view'
import { undergrowth } from './lib/undergrowth'
import { bakeViews } from './lib/view-sheet'

/** 나무마다 잎이 떨어지는 자리(x, z, 반지름)와 잎의 갈래. 풀 기능이 낙엽과 솔잎을 거기에 놓는다 */
function* shed(blocks: TreeBlock[], names: string[]): Generator<readonly [number, number, number, Leaf]> {
  for (const b of blocks)
    for (let i = 0; i < b.count; i++) {
      const name = names[b.kind[i]] ?? ''
      if (/^(shrub|hedge)/.test(name)) continue
      const leaf = /pine|needle/.test(name) ? 'pine' : name.startsWith('ginkgo') ? 'ginkgo' : 'broad'
      yield [b.pos[i * 4], b.pos[i * 4 + 2], 4.6 * b.scale[i * 4], leaf]
    }
}

/**
 * 숲과 가로수, 산울타리. 자리는 scripts/build_trees.py가 정해 둔다(숲의 범위와 도로에서 만든 추정이다). 생김새는 scripts/make_trees.py가 만든다.
 * 가까이는 잔가지 카드와 줄기의 형상, 멀리는 그 형상을 여러 방향에서 찍어 둔 그림 한 장으로 그린다.
 */
export const create: CreateFeature = async (ctx) => {
  const small = ctx.quality.smallTextures
  const [assets, plants] = await Promise.all([loadTreeAssets(small), loadBin('vegetation/plants.bin')])
  const views = bakeViews(ctx.renderer, assets, (name) => name.startsWith('hedge'), small ? 64 : 128, small ? 8 : 12)
  const field = new TreeField(assets, views, {
    distance: ctx.quality.distance,
    soft: ctx.quality.traa,
    fine: ctx.quality.distance > 1,
    leafLight: (m) => (m.envNode = ctx.skyLight(vec2(1)) as never),
    barkLight: (m, open) => (m.envNode = ctx.skyLight(vec2(open)) as never),
  })
  field.group.name = 'vegetation'
  ctx.scene.add(field.group)
  const canopy = createCanopy(ctx.groundAt)
  const planted: TreeBlock[] = []
  for (const prefix of ['f', 's']) {
    const pos = plants.data[`${prefix}_pos`] as Float32Array | undefined
    if (!pos) continue
    // 높이는 그려지는 땅에서 읽는다(땅이 바뀌어도 나무가 뜨거나 묻히지 않는다)
    for (let i = 0; i < pos.length; i += 4) pos[i + 1] = ctx.groundAt(pos[i], pos[i + 2])
    const block: TreeBlock = {
      count: pos.length / 4,
      pos,
      scale: plants.data[`${prefix}_scale`] as Float32Array,
      color: plants.data[`${prefix}_color`] as Uint8Array,
      kind: plants.data[`${prefix}_kind`] as Uint16Array,
      far: plants.data[`${prefix}_far`] as Uint16Array,
    }
    canopy.add(pos)
    if (prefix === 'f') field.add('shrubs', undergrowth(block, assets.names, ctx.groundAt))
    for (let i = 0; i < block.count; i++) block.kind[i] %= NO_SHRUB
    field.add(prefix, block)
    planted.push(block)
  }
  if (ctx.quality.grass > 0) fillCanopy(shed(planted, assets.names))
  const still = ctx.params.has('freeze')
  // 움직임을 줄이라고 한 기기에서는 바람을 끈다
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  return {
    name: 'vegetation',
    foliage: () => canopy.around(ctx.camera.position),
    update(dt) {
      treeView.eye.value.copy(ctx.camera.position)
      treeView.frame.value = frame++ % 64
      treeView.wind.value = calm.matches ? 0 : 1
      treeView.before.value = treeView.time.value
      if (!still) treeView.time.value += dt
      field.update(ctx.camera)
    },
  }
}
