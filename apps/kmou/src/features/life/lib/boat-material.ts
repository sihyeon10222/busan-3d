import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { movingTransform } from '../../../shared/scene/moving-batch'
import { attribute, float, fract, mix, positionGeometry, select, step, varying, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { light } from './solid-material'

/** 밤에 켜진 선실 창과 어선의 집어등(노출을 곱한 뒤의 밝기) */
const CABIN = 0.9
const LURE = 3.4

/** 배의 재질. 정점 색의 넷째 값이 쓰임을 정한다: 0 제 색, 40 배마다 다른 선체색, 80 집어등, 120 선실의 창(scripts/build_life.py의 k_col) */
export const createBoatMaterial = (ctx: CampusContext) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'life-boat'
  const t = movingTransform()
  m.positionNode = t.position
  m.normalNode = t.normal
  const part = varying(attribute('col', 'vec4'))
  const use = part.a
    .mul(255 / 40)
    .round()
    .toVar('boatUse')
  const is = (k: number): N => select(use.sub(k).abs().lessThan(0.5), float(1), float(0))
  const base = part.rgb.mul(part.rgb)
  const albedo = mix(base, t.tint.rgb, is(1)).toVar('boatColor')
  const glass = is(3)
  m.colorNode = albedo
  m.roughnessNode = mix(mix(float(0.62), float(0.3), is(1)), float(0.08), glass)
  m.clearcoatNode = is(1).mul(0.4)
  m.clearcoatRoughnessNode = float(0.15)
  m.clearcoatNormalNode = t.normal
  // 창은 두어 칸 걸러 켜져 있다
  const at = varying(positionGeometry)
  const cell = vec2(at.x.div(2.6).floor(), at.y.div(3).floor())
  const on = step(0.45, fract(cell.dot(vec2(12.9898, 78.233)).sin().mul(43758.5453)))
  const glow = vec3(1, 0.86, 0.62)
    .mul(glass)
    .mul(on)
    .mul(CABIN)
    .add(vec3(0.95, 0.98, 1).mul(is(2)).mul(LURE))
  light(m, ctx, albedo, glow.mul(world.night).div(world.exposure))
  return m
}
