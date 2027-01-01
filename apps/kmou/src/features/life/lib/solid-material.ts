import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { lampPool, nightFill } from '../../../shared/tsl/lamps'
import { attribute, float, normalWorld, positionWorld, varying, vec3, type N } from '../../../shared/tsl/tsl'
import { skyBands } from '../../../shared/tsl/world'

/** 하늘빛과 가까운 등의 빛을 받게 한다. 바깥 재질이면 모두 같은 규칙이다(나무 밑과 건물 사이에서는 하늘이 덜 보이고, 아래를 보는 면은 더 어둡다) */
export const light = (m: MeshPhysicalNodeMaterial, ctx: CampusContext, albedo: N, glow: N = vec3(0)) => {
  m.envNode = ctx.skyLight(skyBands(positionWorld).mul(normalWorld.y.smoothstep(-0.6, 0.2).mul(0.65).add(0.35))) as never
  m.emissiveNode = albedo.mul(lampPool().add(nightFill(float(0.5)))).add(glow)
}

/** shape.ts로 만든 것의 재질. glow = 색과 여벌 값을 받아 스스로 내는 빛을 돌려준다 */
export const createSolidMaterial = (ctx: CampusContext, name: string, glow?: (albedo: N, key: N) => N) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = name
  const col = varying(attribute('col', 'vec4'))
  const mat = varying(attribute('mat', 'vec4'))
  const albedo = col.rgb.mul(col.rgb).toVar('lifeAlbedo')
  m.colorNode = albedo
  m.roughnessNode = mat.x
  m.metalnessNode = mat.y
  light(m, ctx, albedo, glow?.(albedo, col.a))
  return m
}
