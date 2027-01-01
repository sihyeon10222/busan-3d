import { hash3 } from '../../../shared/tsl/math'
import { If, abs, float, floor, fract, mix, positionWorld, smoothstep, uint, uvec3, vec2, vec3 } from '../../../shared/tsl/tsl'
import { createGround, on, stepBl, voro } from './ground-base'
import { normalWorldGeometry } from './nodes'
import { LAYER as L, line, noise, type Surfaces } from './surfaces'
import { GROUND, UV } from './vertex'
import type { ZoneLight } from './zone-light'

/** 건물 사이 부지, 물받이, 화강석 연석과 턱. */
export const createGroundMaterial = (s: Surfaces, light: ZoneLight) =>
  createGround('zone-ground', s, light, ({ at, is, P, gx, gy, px, near, n0, n1, n2, tint }, out) => {
    const c = out.color
    If(is(GROUND.yard), () => {
      const v = voro(P.add(vec2(n0.mul(4), n1.mul(2))), 0.09)
      const old = on(v.x.greaterThan(0.42)).toVar()
      const layer = mix(float(L.cracked), float(L.asphalt2), old)
      const size = mix(float(s.sizeOf(L.cracked)), float(s.sizeOf(L.asphalt2)), old).toVar()
      c.assign(
        mix(vec3(0.205, 0.195, 0.178), vec3(0.09, 0.089, 0.087), old)
          .mul(tint(layer, size))
          .mul(n1.mul(0.4).add(0.72))
          .mul(v.y.mul(0.3).add(0.85))
          .mul(
            stepBl(n2.mul(0.5).add(n0.mul(0.5)), 0.54, 0.7)
              .mul(0.3)
              .oneMinus(),
          ),
      )
      out.rough.assign(0.86)
      out.slope.assign(s.relief(P.div(size), layer, gx.div(size), gy.div(size)).mul(0.5))
    })
      .ElseIf(is(GROUND.gutter), () => {
        const q = at.uv.mul(UV.lane)
        const joint = line(abs(fract(q.x).sub(0.5)).oneMinus().sub(0.5), float(0.012), px)
        c.mulAssign(tint(L.concrete8, s.sizeOf(L.concrete8)).mul(0.6).add(0.4).mul(n1.mul(0.4).add(0.75)).mul(joint.mul(0.5).oneMinus()))
        c.assign(
          mix(
            c,
            vec3(0.105, 0.092, 0.072),
            stepBl(q.y, 0.1, 0.28)
              .mul(stepBl(n1, 0.25, 0.6))
              .mul(0.55),
          ),
        )
        out.rough.assign(0.85)
      })
      .Else(() => {
        // 화강석: 알갱이와 돌마다 다른 밝기
        const q = at.uv.mul(UV.lane)
        const len = at.par.x.mul(12.75)
        const side = smoothstep(0.5, 0.7, abs(normalWorldGeometry.y)).oneMinus()
        const w = mix(P, vec2(P.x.mul(0.8).add(P.y.mul(0.6)), positionWorld.y), side)
        const k = s.sizeOf(L.granite)
        const d = abs(fract(q.x.div(len)).sub(0.5))
          .oneMinus()
          .sub(0.5)
          .mul(len)
        const joint = line(d, float(0.01), px)
          .mul(on(len.lessThan(8)))
          .mul(at.par.z.oneMinus())
        const tone = hash3(uvec3(uint(floor(q.x.div(len)).add(16)), uint(at.par.y.mul(255).round()), uint(23))).x
        const grit = noise('w', w, 190)
        c.mulAssign(
          mix(float(1), s.shade(w.div(k), L.granite, gx.div(k), gy.div(k)), 0.75)
            .mul(0.78)
            .mul(mix(float(1), grit.mul(0.6).add(0.7), near))
            .mul(tone.mul(0.28).add(0.86))
            .mul(n1.mul(0.4).add(0.8))
            .mul(joint.mul(0.7).oneMinus()),
        )
        out.rough.assign(float(0.72).sub(n1.mul(0.1)))
        out.spec.assign(1)
      })
  })
