/**
 * TSL 함수 모음. three의 노드 타입은 swizzle과 연산자 조합마다 추론이 깨져 셰이더 코드가 형 변환으로 뒤덮인다.
 * 그래서 노드의 느슨한 타입을 이 파일 한 곳에만 두고, 셰이더 밖의 코드는 엄격한 타입을 그대로 쓴다.
 */
import * as TSL from 'three/tsl'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any

export const {
  Break,
  Fn,
  If,
  Loop,
  abs,
  asin,
  atan,
  attribute,
  bool,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  ceil,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  dot,
  exp,
  faceDirection,
  float,
  floor,
  fract,
  fwidth,
  instanceIndex,
  int,
  ivec2,
  ivec3,
  length,
  log2,
  mat3,
  max,
  min,
  mix,
  modelWorldMatrix,
  mrt,
  normalLocal,
  normalView,
  normalWorld,
  normalWorldGeometry,
  normalize,
  output,
  pass,
  pmremTexture,
  positionGeometry,
  positionLocal,
  positionPrevious,
  positionView,
  positionViewDirection,
  positionWorld,
  positionWorldDirection,
  pow,
  reflect,
  round,
  saturate,
  screenCoordinate,
  screenSize,
  screenUV,
  select,
  sign,
  sin,
  sqrt,
  step,
  texture,
  texture3D,
  transformNormalToView,
  uint,
  uniform,
  uniformArray,
  uv,
  uvec2,
  uvec3,
  varying,
  vec2,
  vec3,
  vec4,
  velocity,
  viewportSize,
  fog,
} = TSL as unknown as Record<string, N>

/**
 * 뒤집힌 경계(lo > hi)도 받는 smoothstep. WGSL은 이것을 정하지 않아 브라우저에 따라 셰이더가 통째로 거절될 수 있다.
 * 두 경계가 숫자면 바로 세우고, 셈한 값이면 어느 쪽이 큰지 모르므로 식을 풀어 쓴다.
 */
export const smoothstep = (lo: N, hi: N, x: N): N => {
  if (typeof lo === 'number' && typeof hi === 'number') return lo <= hi ? TSL.smoothstep(lo, hi, x) : (TSL.smoothstep(hi, lo, x) as N).oneMinus()
  // 경계는 벡터일 수도 있다(차 밑의 그늘). float로 바꾸면 한 성분만 남는다
  const t = (TSL.sub(x, lo) as N).div(TSL.sub(hi, lo)).clamp(0, 1)
  return t.mul(t).mul(t.mul(-2).add(3))
}
