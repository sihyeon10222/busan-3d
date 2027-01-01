import { float, saturate, select, uint, vec3, type N } from '../../../shared/tsl/tsl'
import { createGlassMaterial } from './glass-material'
import { vec4 } from './nodes'
import { GLASS, zoneAttributes } from './vertex'
import type { ZoneLight } from './zone-light'

/**
 * 등탑의 전망층과 등롱의 유리(glass_tint). 공용 유리는 가게 창처럼 맑아서, 안이 훤히 비쳐 유리가 없는 난간처럼 보인다.
 * 원본처럼 뒤를 반쯤 가리는 짙은 색유리로 바꾸고, 켜진 등은 비치게 둔다. 가로등의 유리(glass)는 그대로다.
 */
export const createTowerGlassMaterial = (light: ZoneLight) => {
  const m = createGlassMaterial(light)
  const dark = select(zoneAttributes().kind.equal(uint(GLASS.glass_tint)), float(0.76), float(0))
  const base = m.outputNode as unknown as N
  m.outputNode = vec4(base.rgb.mul(dark.mul(0.35).oneMinus()).add(vec3(0.001, 0.005, 0.0064).mul(dark)), saturate(base.a.add(dark)))
  return m
}
