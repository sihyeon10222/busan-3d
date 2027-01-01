import { FrontSide, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { fwidth as fwidthNode, positionPrevious } from 'three/tsl'
import { applyCityLight } from '../../city'
import { lum, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  abs,
  attribute,
  float,
  fract,
  max,
  mix,
  modelWorldMatrix,
  normalWorld,
  positionGeometry,
  positionWorld,
  saturate,
  select,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { maps, world } from '../../../shared/tsl/world'
import { ROLE, deckPools, isLed, nits, roleLight, trussInside } from './night-light'
import { screenScale } from './screen-scale'

/** scripts/web/export_landmarks.py의 종류 번호(3, 9번 바위는 rock-material.ts). 식은 build_landmarks.py와 build_gwangan_bridge.py의 재질을 옮긴 것이다. */
const KIND = { paint: 0, trim: 1, concrete: 2, seaConcrete: 4, steel: 5, asphalt: 6, emit: 7, mark: 8, roof: 10 } as const

const fwidth = fwidthNode as unknown as (n: N) => N
const yes = (c: N) => select(c, float(1), float(0))
const noise = (ch: 'x' | 'y' | 'z' | 'w', p: N, scale: number) => maps.noise.sample(p.mul(scale / { x: 4, y: 4, z: 8, w: 32 }[ch]))[ch]

/** 지붕 면의 반사율이 넘지 못하게 누르는 자리(city/lib/roof-material.ts와 같은 값) */
const ROOF_WHITE = 0.24

/** 광안대교 축에서 옆으로 벗어난 거리(m). 축의 값은 data/processed/bridge_alignment.json */
const deckOffset = (P: N): N => abs(P.x.sub(4815.07).mul(-0.785602).add(P.z.negate().sub(3297.16).mul(0.618733)))

const attributes = () => {
  const flat = (n: N): N => varying(n).setInterpolation('flat')
  const prm = flat(attribute('prm', 'vec4').mul(255).round())
  const col = varying(attribute('col', 'vec4'))
  // 세 다리의 상판은 낡음 자리에 등불을 싣고 온다(night-light.ts의 bridge). 낡음은 한 값으로 둔다
  const lit = yes(abs(prm.w.sub(ROLE.bridge)).lessThan(0.5))
  return {
    color: col.rgb.mul(col.rgb),
    age: mix(col.a, float(0.2), lit),
    pool: col.a.mul(lit),
    rough: prm.x.div(255),
    metal: prm.y.div(255),
    kind: prm.z,
    role: prm.w,
  }
}

/** 색과 거칠기. 옆면은 벽 방향 좌표, 윗면은 평면 좌표로 무늬를 입힌다. */
const surface = (at: ReturnType<typeof attributes>, detailed: boolean) => {
  const P = positionWorld
  const nw = normalWorld
  const is = (k: number) => yes(abs(at.kind.sub(k)).lessThan(0.5))
  const along = select(abs(nw.x).greaterThan(abs(nw.z)), P.z, P.x)
  const flatTop = yes(abs(nw.y).greaterThan(0.7))
  const p = mix(vec2(along, P.y), P.xz, flatTop).toVar()
  const side = vec2(along.mul(1.9), P.y.mul(0.1))
  const big = noise('x', p, 0.06).toVar()
  const mid = noise('y', p, 0.7).toVar()
  const fine = noise('z', p, 2.6).toVar()
  const streak = mix(noise('z', side, 1.6), float(0.45), flatTop).toVar()
  const base = at.color
  const age = at.age

  const paint0 = base.mul(mid.mul(0.24).add(0.88))
  const paint = mix(paint0, paint0.mul(0.5), stepBl(streak, 0.56, 0.82).mul(age).mul(0.5))
  const trim0 = base.mul(mid.mul(0.32).add(0.84))
  const trim = mix(trim0, trim0.mul(0.45), stepBl(streak, 0.52, 0.8).mul(age).mul(0.4))
  let c: N = mix(paint, trim, is(KIND.trim).add(is(KIND.roof)))
  if (detailed) {
    const conc0 = base.mul(big.mul(0.26).add(mid.mul(0.16)).add(0.8))
    let conc: N = mix(conc0, conc0.mul(vec3(0.62, 0.59, 0.54)), stepBl(streak, 0.52, 0.8).mul(age.mul(0.4).add(0.06))).mul(vec3(0.93, 0.87, 0.8))
    // 거푸집 이음: 4.5m마다 옅은 가로줄. 화소보다 가늘어지면 사라진다
    const joint = P.y.div(4.5)
    const jw = fwidth(joint).max(0.006)
    conc = conc.mul(
      float(1).sub(
        smoothstep(0, jw, abs(fract(joint).sub(0.5)))
          .oneMinus()
          .mul(0.22)
          .mul(float(0.006).div(jw))
          .mul(flatTop.oneMinus()),
      ),
    )
    conc = mix(conc, vec3(0.05, 0.052, 0.042), stepBl(P.y, 2.2, 0.3).mul(0.75))
    c = mix(c, conc, is(KIND.concrete))
    // 바닷물에 잠기는 콘크리트: 수위선의 물때와 소금기
    const edge = P.y.add(mid.sub(0.5).mul(1.1))
    // 원본은 여기에 솔질한 콘크리트 사진을 반쯤 섞는다. 그 평균색만큼 어둡고 누렇게 한다
    let sea: N = mix(base.mul(vec3(0.72, 0.66, 0.57)).mul(fine.mul(0.2).add(0.9)), vec3(0.33, 0.31, 0.27), stepBl(big, 0.35, 0.7).mul(0.35))
    sea = mix(sea, vec3(0.16, 0.145, 0.12), stepBl(streak, 0.55, 0.78).mul(0.2))
    sea = mix(mix(sea, vec3(0.05, 0.048, 0.034), stepBl(edge, 1.15, 0.75)), vec3(0.022, 0.024, 0.016), stepBl(edge, 0.62, 0.3))
    c = mix(c, sea, is(KIND.seaConcrete))
    c = mix(c, base.mul(mix(float(0.8), float(1.3), big)).mul(mid.mul(0.3).add(0.85)), is(KIND.asphalt))
  }
  let steel: N = mix(base, vec3(0.52, 0.5, 0.45), stepBl(big, 0.35, 0.75).mul(0.22))
  steel = mix(steel, vec3(0.34, 0.31, 0.26), stepBl(streak, 0.56, 0.78).mul(0.3))
  if (detailed)
    steel = mix(
      steel,
      vec3(0.16, 0.065, 0.026),
      stepBl(fine, 0.6, 0.7)
        .mul(stepBl(age, 0.35, 0.9))
        .mul(stepBl(noise('y', p, 0.35), 0.52, 0.66)),
    )
  c = mix(c, steel, is(KIND.steel))
  c = mix(c, mix(base, vec3(0.16), stepBl(noise('z', P.xz, 6), 0.52, 0.72).mul(0.6)), is(KIND.mark))
  c = mix(c, base, is(KIND.emit))
  // 트러스 안쪽, 상판 밑의 가로보와 다리 밑면은 상판과 물 사이에 끼어 하늘빛을 거의 받지 못한다
  const isRole = (k: number) => yes(abs(at.role.sub(k)).lessThan(0.5))
  const inside = isRole(ROLE.truss).mul(trussInside(P))
  // 두 상판 사이로 깊이 들어갈수록 어둡다. 원본(gwangalli_M3)에서 햇빛은 가로보의 바깥 끝 몇 m에만 든다
  const deep = smoothstep(5, 11, deckOffset(P)).oneMinus()
  const below = isRole(ROLE.under)
  const isBuilding = max(max(isRole(ROLE.none), isRole(ROLE.shaft)), max(isRole(ROLE.canopy), max(isRole(ROLE.crown), isRole(ROLE.beacon))))
  const under = stepBl(nw.y, -0.55, -0.92).mul(isBuilding.oneMinus())
  const ao = float(1)
    .sub(inside.mul(mix(float(0.84), float(0.95), deep)))
    .mul(float(1).sub(max(under.mul(0.62), below.mul(0.8))))
  // 실시간 그림자가 닿지 않는 먼 곳에서는 안쪽 부재에 드는 햇빛도 줄인다
  const far = smoothstep(450, 700, P.sub(screenScale.eye).length())
  c = c
    .mul(mix(float(1), mix(float(0.7), float(0.16), deep), inside))
    .mul(mix(float(1), float(0.5), inside.mul(far)))
    .mul(mix(float(1), float(0.16), below.mul(far)))
    .mul(mix(float(1), float(0.6), max(under, below)))
    .toVar('landmarkColor')
  // 전시장과 백화점의 흰 지붕은 몇 해면 회색이 된다. 도시 지붕(city/lib/roof-material.ts)과 같은 자리에서 누른다
  const soot = lum(c).toVar()
  const roofed = yes(at.role.lessThan(0.5)).mul(smoothstep(0.75, 0.95, nw.y))
  c = c.mul(
    mix(
      float(1),
      float(ROOF_WHITE).div(soot.max(0.01)),
      smoothstep(ROOF_WHITE * 0.8, ROOF_WHITE * 1.6, soot)
        .mul(0.85)
        .mul(roofed),
    ),
  )
  // 상판 밑에는 바다가 되비추는 푸른빛만 닿는다(원본의 가장 어두운 자리도 검정이 아니라 짙은 남색이다)
  const seaGlow = vec3(0.0002, 0.0022, 0.0052).mul(max(inside, below)).mul(world.daylight)
  // 금속 지붕은 매끈한 거울이 아니다. 거칠기 0.32의 금속으로 두면 해를 마주 볼 때 전시장 지붕이 통째로 흰 판이 된다(air 29)
  return { color: c, rough: max(at.rough, roofed.mul(0.85)), metal: at.metal.mul(roofed.oneMinus()), ao, glow: seaGlow }
}

/** 등갓과 경고등: 원본처럼 낮에도 켜져 있고(2500 nit) 밤에 더 또렷하다. */
const lampGlow = (at: ReturnType<typeof attributes>): N => {
  const is = (k: number) => yes(abs(at.role.sub(k)).lessThan(0.5))
  return vec3(1, 0.93, 0.8)
    .mul(nits(2500))
    .mul(is(ROLE.lamp).add(is(ROLE.beacon)))
    .add(vec3(0.9, 0.03, 0.015).mul(nits(900)).mul(is(ROLE.red)))
}

/** 유리 고층의 층 테에 곱하는 색(landmark-set.ts의 sheen이 1인 물체에만). 0이면 도장색 그대로 */
export const towerSheen = uniform(1)
const SHEEN = [0.17, 0.29, 0.46] as const
const withSheen = (color: N): N => {
  const own = uniform(0).onObjectUpdate(({ object }: { object: { userData: { sheen?: number } } }) => object.userData.sheen ?? 0)
  return mix(color, color.mul(vec3(...SHEEN)), own.mul(towerSheen))
}

/** 콘크리트, 도장, 강재, 바위처럼 값만 다른 재질을 한 셰이더로 그린다. */
export const createSurfaceMaterial = () => {
  const m = new MeshPhysicalNodeMaterial({ side: FrontSide })
  m.name = 'landmark-surface'
  const at = attributes()
  const s = surface(at, true)
  s.color = withSheen(s.color)
  m.userData.switches = { towerSheen, deckPools }
  m.colorNode = s.color
  m.roughnessNode = s.rough
  m.metalnessNode = s.metal
  m.aoNode = s.ao
  applyCityLight(m, s.color, roleLight(at.role, positionWorld, normalWorld, s.color, at.pool).add(lampGlow(at)).add(s.glow))
  return m
}

/** 얇은 부재가 화면에서 차지할 최소 반폭(화소). 0.5보다 조금 넓어야 비스듬한 선도 끊기지 않는다. */
const HALF_WIDTH = 0.56

/**
 * 케이블, 행어, 난간, 트러스 부재. 화면에서 한 화소보다 가늘어지면 한 화소로 부풀리고 그만큼 옅게 섞는다.
 * 멀리서는 깊이를 쓰지 않는다. 깊이를 쓰면 뒤의 하늘까지 가까운 물체로 보고 해무가 선 모양으로 걸린다.
 */
export const createThinMaterial = (near: boolean) => {
  const m = new MeshPhysicalNodeMaterial({ transparent: true, depthWrite: near })
  m.name = near ? 'landmark-thin-near' : 'landmark-thin-far'
  const at = attributes()
  const thin = attribute('thin', 'vec4')
  const radius = thin.w.mul(1.27)
  const world0 = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz
  const want = world0.sub(screenScale.eye).length().mul(screenScale.pixel).mul(HALF_WIDTH)
  const scale = uniform(1).onObjectUpdate(({ object }: { object: { scale: { x: number } } }) => object.scale.x)
  const grown = positionGeometry.add(
    thin.xyz
      .normalize()
      .mul(max(want.sub(radius), 0))
      .div(scale),
  )
  m.positionNode = Fn(() => {
    const p = grown.toVar()
    ;(positionPrevious as N).assign(p)
    return p
  })()
  m.castShadowPositionNode = positionGeometry
  const cover = saturate(varying(radius.div(max(want, 1e-4))).mul(1.35))
  const s = surface(at, false)
  s.color = withSheen(s.color)
  m.colorNode = vec4(s.color, 1)
  // 밤의 조명 선은 빛 번짐 때문에 실제 굵기보다 넓게 보인다
  m.opacityNode = mix(cover, max(cover, float(0.4)), isLed(at.role).mul(smoothstep(0.2, 0.9, world.night)))
  m.roughnessNode = s.rough
  m.metalnessNode = at.metal
  m.aoNode = s.ao
  applyCityLight(m, s.color, roleLight(at.role, positionWorld, normalWorld, s.color, at.pool).add(lampGlow(at)).add(s.glow))
  return m
}
