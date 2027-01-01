import { abs, float, fract, mix, saturate, vec3, type N } from '../../../shared/tsl/tsl'
import { crease, createGround, stepBl, voro } from './ground-base'
import { LAYER as L, line, type Surfaces } from './surfaces'
import { UV } from './vertex'
import type { ZoneLight } from './zone-light'

/** 원본 노이즈의 퍼짐으로 줄인다(fbm.ts와 같은 까닭) */
const calm = (x: N): N => x.sub(0.5).mul(0.46).add(0.5)

/**
 * 태종대 순환 도로의 아스팔트. 공용 차도(road-material.ts)와 같은 식인데, 얼룩의 퍼짐을 원본에 맞춰 균열이 드물고 낡아 바랜 잿빛이다.
 * 한 차로뿐이라 바퀴 자국 두 줄이 길 한가운데에 놓인다. uv는 (길 방향 거리, 중심선에서 옆 거리).
 */
export const createRingRoadMaterial = (s: Surfaces, light: ZoneLight) =>
  createGround('zone-ring-road', s, light, ({ at, P, gx, gy, px, near, tint, ...g }, out) => {
    const [n0, n1, n2, n3] = [g.n0, g.n1, g.n2, g.n3].map((x) => calm(x).toVar())
    const hw = at.par.y.mul(12.75)
    const q = at.uv.mul(UV.lane).toVar()
    const across = q.y.sub(20).toVar()
    const size = s.sizeOf(L.asphalt4)
    const t = tint(L.asphalt4, size).toVar()
    // 골재: 밝은 돌과 검은 틈. 바퀴에 닳은 자리일수록 밝은 돌이 드러난다
    const v = voro(P, 110)
    const agg = mix(float(0.86), mix(v.x.mul(0.3).add(0.78), float(1.75), stepBl(v.x, 0.6, 0.95)).mul(stepBl(v.z, 0.45, 0.85).mul(0.34).oneMinus()), near)
    const c = vec3(0.112, 0.106, 0.098).mul(n0.mul(0.44).add(0.78)).mul(t).mul(agg).mul(n1.mul(0.5).add(0.75)).mul(n3.mul(0.28).add(0.86)).toVar()
    const f = abs(across).add(n0.sub(0.5).mul(0.6)).toVar()
    const track = stepBl(abs(f.sub(0.85)), 0.5, 0.05).toVar()
    const oil = stepBl(f, 0.4, 0)
      .mul(stepBl(n1, 0.44, 0.56))
      .toVar()
    c.mulAssign(track.mul(0.34).add(1).mul(oil.mul(0.3).oneMinus()))
    const e = crease(P.add(n1.sub(0.5).mul(1.2)), 0.2, px)
    c.mulAssign(
      line(e, float(0.012), px)
        .mul(stepBl(n0, 0.55, 0.62))
        .mul(0.5)
        .oneMinus(),
    )
    // 산에서 씻겨 내려온 흙과 솔잎이 길가에 몰린다
    const ed = hw.sub(abs(across))
    const dust = saturate(
      stepBl(ed, 0.9, 0.1)
        .mul(stepBl(n1.mul(0.6).add(n2.mul(0.5)), 0.46, 0.62))
        .mul(0.8)
        .add(stepBl(ed, 0.3, 0).mul(0.35)),
    )
    out.color.assign(mix(c, vec3(0.19, 0.15, 0.105).mul(n3.mul(0.6).add(0.7)), dust.mul(0.6)))
    out.color.mulAssign(
      stepBl(abs(fract(q.x.div(37)).sub(0.5)), 0.4985, 0.4998)
        .mul(0.4)
        .oneMinus(),
    )
    out.rough.assign(saturate(float(0.93).sub(track.mul(0.13)).sub(oil.mul(0.2))))
    out.spec.assign(0.44)
    out.slope.assign(s.relief(P.div(size), float(L.asphalt4), gx.div(size), gy.div(size)).mul(s.slopeOf(L.asphalt4)))
  })
