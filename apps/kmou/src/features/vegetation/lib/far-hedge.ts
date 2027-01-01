import { BoxGeometry, MeshStandardNodeMaterial, type MeshStandardNodeMaterial as Standard } from 'three/webgpu'
import { InstanceField, instanceTransform } from '../../../shared/scene/instance-field'
import { lampOnLeaves, nightFill } from '../../../shared/tsl/lamps'
import { attribute, float, mix, normalWorld, positionWorld, step, varying, vec3, type N } from '../../../shared/tsl/tsl'
import { LAMP_COLOR, maps } from '../../../shared/tsl/world'
import { speciesOf } from './species'
import { treeDistance } from './tree-view'

/** 산울타리 한 토막의 길이, 높이, 폭(m). scripts/make_trees.py의 HEDGE와 같은 값 */
const SIZE = [1, 0.82, 0.72] as const
/** 이 거리(m)까지 남긴다. 품질 배율이 곱해진다 */
const UNTIL = 2600
/** 잎과 잎 사이의 그늘을 한데 본 몫: 윗면과 옆면. 가벼운 형상이 상자로 바뀌는 거리에서 나란히 놓고 맞췄다 */
const SHADE = { top: 0.72, side: 0.5 }

/**
 * 멀리서 본 산울타리: 토막마다 상자 하나. 나무처럼 그림 한 장으로 세우면 길게 이어진 띠가 끊기고,
 * 없애면 길 가운데에 맨흙만 남는다. from = 이보다 가까우면 잎이 있는 형상이 맡으므로 숨는다.
 */
export const createFarHedge = (light: (m: Standard) => void, from: number, distance: number) => {
  const box = new BoxGeometry(...SIZE).translate(0, SIZE[1] / 2, 0)
  const m = new MeshStandardNodeMaterial({ roughness: 0.95 })
  m.name = 'hedge-far'
  const t = instanceTransform()
  const ip = attribute('iPos', 'vec4')
  m.positionNode = mix(ip.xyz, t.position, step(from, treeDistance(ip.xyz)))
  m.normalNode = t.normal
  const patch = maps.noise.sample(positionWorld.xz.mul(0.23)).x
  // 옆면은 잎이 겹쳐 윗면보다 어둡다
  const shade = mix(float(SHADE.side), float(SHADE.top), normalWorld.y.max(0)).mul(patch.mul(0.5).add(0.75))
  // 토막마다의 물든 정도(0 = 연두, 0.4 = 짙은 초록, 1 = 붉은 것)로 잎의 색을 고른다. 가까운 형상과 같은 값이다
  const turned = varying(attribute('iColor', 'vec4').r)
  const [fresh, green, red] = speciesOf('hedge_a').leaf
  const leaf = mix(mix(vec3(...fresh), vec3(...green), turned.div(0.4).clamp(0, 1)), vec3(...red), turned.sub(0.4).div(0.6).clamp(0, 1))
  // 볕과 등이 잎을 뚫고 나온 만큼 가까운 형상이 더 푸르다
  const albedo: N = leaf.mul(shade).mul(vec3(0.78, 1.28, 0.6))
  m.colorNode = albedo
  m.emissiveNode = albedo.mul(
    vec3(...LAMP_COLOR)
      .mul(lampOnLeaves(positionWorld))
      .add(nightFill(0.6)),
  )
  light(m)
  const field = new InstanceField([{ name: 'hedge-far', lods: [{ geometry: box, until: UNTIL }] }], m, 125, 0)
  field.distance = distance
  return field
}
