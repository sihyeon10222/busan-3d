import { SHINE, reflective, shineAtNight } from '../../../shared/tsl/reflective'
import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { stepBl } from '../../../shared/tsl/math'
import { Fn, cameraPosition, dFdx, dFdy, float, max, positionWorld, smoothstep, uint, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { normalWorldGeometry, property } from './nodes'
import { noise, tiltNormal, type Surfaces } from './surfaces'
import { zoneAttributes } from './vertex'
import type { ZoneLight } from './zone-light'

export interface GroundInput {
  at: ReturnType<typeof zoneAttributes>
  is: (k: number) => N
  /** (동, 북) m */
  P: N
  gx: N
  gy: N
  /** 화소 하나의 크기(m) */
  px: N
  /** 가까우면 1 */
  near: N
  /** 큰 얼룩(0.12/m), 중간(약 1/m), 잔 얼룩(4/m), 알갱이(16/m) */
  n0: N
  n1: N
  n2: N
  n3: N
  tint(i: number | N, size: number | N, q?: N): N
}

/** 밤에 불빛이 옅게 비치는 노면. 풀·흙·나무 바닥은 비추지 않고, 석판(zone-slab-ground)은 이미 제 거울을 갖고 있다 */
const WET_AT_NIGHT = new Set(['zone-road', 'zone-wide-road', 'zone-ring-road', 'zone-paver-ground', 'zone-sett-ground', 'zone-ground'])

/**
 * 바닥 재질의 뼈대. 노이즈 네 가지를 그림 두 번 읽기로 얻는다(채널마다 칸 수가 다른 것을 이용).
 * 차도, 보도블록, 나머지를 한 셰이더에 몰면 화소마다 드는 값이 두 배 가까이 되어 재질을 나눠 둔다.
 */
export const createGround = (
  name: string,
  s: Surfaces,
  light: ZoneLight,
  paint: (g: GroundInput, out: { color: N; rough: N; spec: N; slope: N }) => void,
  sheen = 1,
) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = name
  const at = zoneAttributes()
  const rough = property('float', 'zGroundRough')
  const slope = property('vec2', 'zGroundSlope')
  const spec = property('float', 'zGroundSpec')
  const color = Fn(() => {
    const P = vec2(positionWorld.x, positionWorld.z.negate()).toVar()
    const gx = dFdx(P).toVar()
    const gy = dFdy(P).toVar()
    const A = maps.noise.sample(P.mul(0.12 / 4)).toVar()
    const B = maps.noise.sample(P.mul(0.5)).toVar()
    const c = at.color.toVar()
    rough.assign(0.88)
    slope.assign(vec2(0))
    spec.assign(0.56)
    paint(
      {
        at,
        is: (k) => at.kind.equal(uint(k)),
        P,
        gx,
        gy,
        px: max(gx.length(), gy.length()).toVar(),
        near: smoothstep(4, 26, positionWorld.sub(cameraPosition).length()).oneMinus().toVar(),
        n0: A.x,
        n1: A.w,
        n2: B.z,
        n3: B.w,
        tint: (i, size, q = P) =>
          typeof i === 'number' ? s.shade(q.div(size), i, gx.div(size), gy.div(size)) : s.shadeAt(q.div(size), i, gx.div(size), gy.div(size)),
      },
      { color: c, rough, spec, slope },
    )
    return c
  })().toVar('zGroundColor')
  m.colorNode = color
  m.roughnessNode = rough
  m.specularColorNode = vec3(spec)
  // 스치는 각의 반사. 거친 바닥이 지평선의 밝은 하늘을 그대로 되비추면 넓은 교차로가 허옇게 뜬다
  if (sheen < 1) m.specularIntensityNode = float(sheen)
  const n = normalWorldGeometry
  if (WET_AT_NIGHT.has(name)) {
    const [much, soft] = name.endsWith('-road') ? SHINE.track : SHINE.block
    const [amount, blur] = shineAtNight(much, soft)
    m.mrtNode = reflective(amount.mul(smoothstep(0.9, 0.98, n.y)), blur)
  }
  m.normalNode = tiltNormal(n, vec3(1, 0, 0), vec3(0, 0, -1), slope.mul(smoothstep(0.5, 0.8, n.y)))
  light.apply(m, color)
  return m
}

const VORO = 24
/** 칸 노이즈(도시의 voro 그림: xy 난수, z 거리). scale은 1/m. */
export const voro = (p: N, scale: number): N => maps.voro.sample(p.mul(scale / VORO))

/** 두 노이즈가 만나는 등고선까지의 거리(m). 갈라진 금을 그린다. */
export const crease = (p: N, scale: number, px: N): N => {
  const a = noise('y', p, scale * 1.7).sub(0.5)
  const g = max(vec2(dFdx(a), dFdy(a)).length(), 1e-6)
  return a.abs().div(g).mul(px)
}

export const on = (c: N): N => c.select(float(1), float(0))
export { stepBl }
