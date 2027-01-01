import { DoubleSide, MeshPhysicalNodeMaterial, type Texture } from 'three/webgpu'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  Fn,
  attribute,
  cos,
  dFdx,
  dFdy,
  float,
  log2,
  max,
  mix,
  normalLocal,
  positionGeometry,
  positionWorld,
  screenCoordinate,
  sin,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { noise } from './surfaces'
import type { ZoneLight } from './zone-light'

/** 정점에 흔들리는 폭을 담는 배율(m). ground-cover.ts가 par.z에 넣는다 */
export const SWAY = 0.25

/** 바람의 시각. 앞 프레임의 자리를 알아야 시간 누적이 번지지 않으므로 두 값을 함께 둔다. */
export const wind = { now: uniform(0), before: uniform(0) }

/**
 * 구운 그늘을 제자리에서 읽게 한다. 해의 색은 벽에서 9m 나간 자리의 그늘을 읽는데(world.ts의 besideWall), 선 잎판을 벽으로 보면
 * 9m 옆의 더 높은 땅에 묻힌 것으로 쳐 볕이 꺼진다. 실시간 그림자가 없는 단계에서 잔디가 검은 조각으로 보이던 까닭이다.
 * 밝기를 정하는 법선은 재질이 따로 준다(normalNode)
 */
const grounded = (position: N): N =>
  Fn(() => {
    const p = vec3(position).toVar()
    normalLocal.assign(vec3(0, 1, 0))
    return p
  })()

/** 인스턴스를 세로축으로만 돌려 세운다. 풀은 기울이지 않는다. */
const stand = () => {
  const at = attribute('iPos', 'vec4')
  const size = attribute('iScale', 'vec4').xyz
  const c = cos(at.w).toVar()
  const s = sin(at.w).toVar()
  const spin = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
  const color = attribute('iColor', 'vec4')
  const foot = spin(positionGeometry.mul(size)).add(at.xyz).toVar()
  // 끝으로 갈수록 크게 흔들린다. 지나가는 바람결이 보이게 자리마다 때가 다르다
  const reach = positionGeometry.y.max(0).mul(size.y).toVar()
  const bend = attribute('par', 'vec4').z.mul(SWAY).mul(reach.mul(reach).mul(1.4).min(1.6))
  const phase = at.x.mul(0.21).add(at.z.mul(0.17))
  const gust = (t: N): N =>
    sin(t.mul(1.3).add(phase))
      .mul(0.6)
      .add(sin(t.mul(3.1).add(phase.mul(2.7))).mul(0.4))
      .add(0.35)
  const moved = (t: N): N => foot.add(vec3(0.85, -0.15, 0.5).mul(bend.mul(gust(t))))
  return {
    position: grounded(movedPosition(moved(wind.now), moved(wind.before))),
    normal: varying(spin(attribute('normal', 'vec3'))).normalize(),
    color: varying(color.rgb.mul(color.rgb)).setInterpolation('flat'),
    random: varying(vec2(at.x, at.z).dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract()).setInterpolation('flat'),
  }
}

const tinted = (T: ReturnType<typeof stand>) => {
  const raw = varying(attribute('col', 'vec4')).setInterpolation('flat')
  return raw.rgb
    .mul(raw.rgb)
    .mul(mix(vec3(1), T.color, raw.w))
    .mul(T.random.mul(0.36).add(0.82))
}

/** 풀, 울타리, 덤불의 잎판. 가로수 잎(createLeafMaterial)과 같은 그림을 쓴다. */
export const createCoverMaterial = (map: Texture, width: number, light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'zone-cover-frame'
  const T = stand()
  m.positionNode = T.position
  const q = uv()
  const t = texture(map, q)
  const level = max(log2(max(dFdx(q).length(), dFdy(q).length()).mul(width)), 0)
  // 인스턴스 색을 받는 식생은 그 색이 곧 잎의 색이고, 나머지는 원형의 색에 얼룩만 준다
  const c = tinted(T).mul(t.rgb.mul(t.rgb).mul(2.5)).toVar('zCoverColor')
  m.colorNode = c
  m.opacityNode = t.a.mul(level.mul(0.1).add(1))
  const tick = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (frameId % 32) * 5.588)
  const p = screenCoordinate.xy.add(tick)
  const ign = p.x.mul(0.06711056).add(p.y.mul(0.00583715)).fract().mul(52.9829189).fract()
  m.alphaTestNode = mix(float(0.5), ign.mul(0.8).add(0.12), smoothstep(0, 1.2, level))
  m.roughnessNode = float(0.85)
  m.normalNode = transformNormalToView(T.normal)
  m.specularIntensityNode = float(0)
  light.apply(m, c, { normal: T.normal })
  return m
}

/** 돌조각처럼 굳은 것. */
export const createCoverSolidMaterial = (light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-cover-solid-frame'
  const T = stand()
  m.positionNode = T.position
  // 돌조각이 놓인 바위와 같은 얼룩을 준다. 한 가지 색이면 바위 위에 회색 딱지를 붙인 것처럼 뜬다
  const w = positionWorld
  const mottle = noise('z', vec2(w.x.add(w.y), w.z.sub(w.y)), 7)
    .mul(1.1)
    .add(0.45)
    .mul(
      noise('w', vec2(w.x.sub(w.y), w.z.add(w.y)), 34)
        .mul(0.7)
        .add(0.65),
    )
  const c = tinted(T)
    .mul(mottle)
    .mul(mix(vec3(1.12, 0.98, 0.8), vec3(1), T.random))
    .toVar('zCoverSolidColor')
  m.colorNode = c
  m.roughnessNode = float(0.92)
  m.normalNode = transformNormalToView(T.normal)
  light.apply(m, c, { normal: T.normal })
  return m
}
