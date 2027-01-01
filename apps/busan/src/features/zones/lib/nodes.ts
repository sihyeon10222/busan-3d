/** shared/tsl/tsl.ts에 없는 TSL 함수. 같은 까닭(타입 추론이 깨짐)으로 느슨한 타입을 쓴다. */
import * as TSL from 'three/tsl'
import { modelWorldMatrix, type N } from '../../../shared/tsl/tsl'

export const {
  property,
  normalWorldGeometry,
  positionViewDirection,
  instanceIndex,
  vertexIndex,
  textureLoad,
  fwidth,
  Loop,
  uvec4,
  vec4,
  frontFacing,
  cameraWorldMatrix,
} = TSL as unknown as Record<string, N>

/**
 * 1m가 물체 좌표로 얼마인지. 합친 묶음은 기기 단계에 따라 배율이 다르므로(blocks.ts의 COARSE) 재질이 정점을 옮길 때 SPAN 대신 이것을 곱한다.
 * 구역의 메시는 세 축의 배율이 같고 돌려 놓지 않는다.
 */
export const perMeter = (): N =>
  modelWorldMatrix
    .mul(vec4(1, 0, 0, 0))
    .xyz.length()
    .reciprocal()
