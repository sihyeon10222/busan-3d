import { Group, Mesh, Vector3, type InstancedBufferGeometry, type MeshPhysicalNodeMaterial } from 'three/webgpu'
import type { CreateFeature } from '../../shared/lib/feature'
import { groundMap } from '../../shared/tsl/ground-map'
import { positionWorld } from '../../shared/tsl/tsl'
import { skyBands } from '../../shared/tsl/world'
import { createGrassMaterial, type BladeOptions } from './lib/grass-material'
import { coneGeometry, createConeMaterial, createLeafMaterial, createPebbleMaterial, leafGeometry, pebbleGeometry } from './lib/litter-material'
import { meadow, type Scatter } from './lib/scatter'
import { tuftGeometry } from './lib/tuft'

interface Blades extends Omit<BladeOptions, 'seed' | 'calm'> {
  /** 한 포기의 줄기 수와 줄기 하나의 마디 수 */
  blades: number
  segments: number
}

/** 화질마다의 풀. 가까울수록 촘촘한 겹을 더 얹는다. 먼 겹은 가까이에도 그대로 서 있어, 겹이 바뀌는 자리에서 튀는 것이 없다 */
const sward = (amount: number): Blades[] => {
  if (amount >= 2)
    return [
      { reach: 5, density: 260, blades: 8, segments: 2, spread: 0.045, width: 0.0032, widen: 0.0002 },
      { reach: 13, density: 102, blades: 8, segments: 1, spread: 0.07, width: 0.0048, widen: 0.0003 },
      { reach: 27, density: 23, blades: 8, segments: 1, spread: 0.13, width: 0.0062, widen: 0.0004 },
      { reach: 54, density: 4.5, blades: 8, segments: 1, spread: 0.24, width: 0.0078, widen: 0.0005 },
    ]
  if (amount >= 1)
    return [
      { reach: 6.5, density: 70, blades: 7, segments: 1, spread: 0.06, width: 0.006, widen: 0.0004 },
      { reach: 17, density: 17, blades: 7, segments: 1, spread: 0.12, width: 0.0088, widen: 0.0006 },
      { reach: 40, density: 3.4, blades: 7, segments: 1, spread: 0.25, width: 0.012, widen: 0.0008 },
    ]
  return [
    { reach: 6, density: 70, blades: 5, segments: 1, spread: 0.07, width: 0.0062, widen: 0.0006 },
    { reach: 18, density: 10, blades: 5, segments: 1, spread: 0.16, width: 0.0085, widen: 0.0009 },
  ]
}

/** 카메라 둘레의 풀과 낙엽, 잔돌. 자리도 모양도 GPU가 셈하고, 땅의 높이와 색은 캠퍼스가 만든 그림(shared/tsl/ground-map)에서 읽는다 */
export const create: CreateFeature = async (ctx) => {
  const amount = ctx.quality.grass
  if (amount <= 0) return { name: 'grass' }
  const root = new Group()
  root.name = 'grass'
  const fields: { scatter: Scatter; mesh: Mesh }[] = []
  const add = (geometry: (n: number) => InstancedBufferGeometry, made: { material: MeshPhysicalNodeMaterial; field: Scatter }) => {
    made.material.envNode = ctx.skyLight(skyBands(positionWorld)) as never
    const mesh = new Mesh(geometry(made.field.instances), made.material)
    mesh.name = made.material.name
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    // 땅보다 먼저 그린다. 풀에 가린 땅의 화소를 셈하지 않는다
    mesh.renderOrder = -1
    root.add(mesh)
    fields.push({ scatter: made.field, mesh })
  }
  const layers = sward(amount)
  // 중간에서는 화면 가림이 풀을 이미 그만큼 어둡게 한다
  const calm = amount >= 1 ? 0.24 : 0
  layers.forEach((l, i) => add((n) => tuftGeometry(l.blades, l.segments, n), createGrassMaterial({ ...l, seed: 11 + i, calm })))
  const far = amount >= 2 ? 1.25 : amount >= 1 ? 1 : 0.6
  add(leafGeometry, createLeafMaterial({ reach: 11 * far, density: 13 * Math.min(1.4, amount + 0.2), seed: 31, size: 0.05 }))
  add(leafGeometry, createLeafMaterial({ reach: 32 * far, density: 2.4 * Math.min(1.4, amount + 0.2), seed: 32, size: 0.065 }))
  add(pebbleGeometry, createPebbleMaterial({ reach: 9 * far, density: 26 * Math.min(1.4, amount + 0.2), seed: 33 }))
  add(coneGeometry, createConeMaterial({ reach: 16 * far, density: 1.1, seed: 34 }))
  groundMap.reach.value = layers[layers.length - 1].reach
  groundMap.thick.value = amount >= 2 ? 0.72 : amount >= 1 ? 0.55 : 0.22
  ctx.scene.add(root)
  const still = ctx.params.has('freeze')
  const eye = new Vector3()
  const ahead = new Vector3()
  return {
    name: 'grass',
    update(dt) {
      ctx.camera.getWorldPosition(eye)
      ctx.camera.getWorldDirection(ahead)
      const y = eye.y - ctx.groundAt(eye.x, eye.z)
      root.visible = !ctx.where.indoors && y < layers[layers.length - 1].reach && groundMap.at.value.w > 0
      if (!still) {
        meadow.last.value = meadow.time.value
        meadow.time.value += dt
      }
      if (!root.visible) return
      meadow.eye.value.set(eye.x, eye.z)
      for (const f of fields) f.scatter.update(eye, ahead)
    },
  }
}
