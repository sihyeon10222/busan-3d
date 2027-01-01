import { If, dFdx, dFdy, float, max, min, mix, saturate, smoothstep, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { createGround, on, stepBl, voro } from './ground-base'
import { property } from './nodes'
import { another, bond, tilt, type Bond } from './stone-bond'
import { LAYER as L, line, type Surfaces } from './surfaces'
import type { StreetMirror } from './street-mirror'
import { SLAB, UV } from './vertex'
import type { ZoneLight } from './zone-light'

/** uv 두 축이 땅 위에서 향하는 쪽(동, 북)과, 그 축으로 잰 화소 하나의 크기(m) */
const axesOf = (q: N, gx: N, gy: N) => {
  const a = dFdx(q).toVar()
  const b = dFdy(q).toVar()
  const det = gx.x.mul(gy.y).sub(gx.y.mul(gy.x)).toVar()
  const sign = on(det.greaterThan(0)).mul(2).sub(1)
  const axis = (u: N, v: N) =>
    vec2(u.mul(gy.y).sub(v.mul(gx.y)), v.mul(gx.x).sub(u.mul(gy.x)))
      .mul(sign)
      .add(vec2(1e-9, 0))
      .normalize()
      .toVar()
  const u = axis(a.x, b.x)
  const v = axis(a.y, b.y)
  const size = (e: N) => vec2(gx.dot(e), gy.dot(e)).length().toVar()
  return { u, v, pu: size(u), pv: size(v) }
}

/**
 * 줄눈이 화소를 덮는 비율. 스치는 각에서는 화소가 앞뒤로만 길쭉하므로 가로 줄눈과 세로 줄눈의 굵기를 따로 견준다.
 * 긴 쪽 하나로 재면 길 방향으로 뻗은 줄눈까지 몇 걸음 앞에서 사라져 판석이 얼룩진 콘크리트로 보인다.
 */
const joints = (b: Bond, w: number | N, h: number | N, width: N, px: N, py: N): N =>
  max(line(min(b.fx, b.fx.negate().add(w)), width, px), line(min(b.fy, b.fy.negate().add(h)), width, py))

/** 돌 가장자리의 둥근 턱이 만드는 기울기(축마다). 폭 r(m) 안에서 가운데로 갈수록 높아진다 */
const dome = (f: N, size: number | N, r: number, rise: number): N => {
  const bell = (d: N) =>
    saturate(d.div(r))
      .mul(saturate(d.div(r)).oneMinus())
      .mul(6)
  return bell(f)
    .sub(bell(f.negate().add(size)))
    .mul(rise / r)
}

/**
 * 남포의 바닥: 모서리가 닳은 화강석 블록(sett3, 약 19 x 11.5cm)과 판석(slab3). lib_hero_mats3.py의 같은 이름 함수.
 * uv는 (길 방향 거리, 옆 거리 + 여유), col 첫 색과 젖은 정도(a), par.yzw 둘째 색.
 * par.x: sett3은 1이면 부채꼴 깔기, slab3은 판 크기(m) x 200/255이고 128을 더한 값이면 회색 띠가 마름모로 엇갈린다.
 * 물기가 길 끝의 하늘을 되비추는 것이 이 거리의 인상이라 구역의 지평선 그림(mirror)으로 반사를 따로 셈한다.
 */
export const createSlabMaterial = (s: Surfaces, light: ZoneLight, mirror: StreetMirror | null = null) => {
  const m = createGround(
    'zone-slab-ground',
    s,
    light,
    ({ at, is, P, gx, gy, near, n0, n1, n2, n3, tint }, out) => {
      const c = out.color
      const second = at.par.yzw.mul(at.par.yzw).toVar()
      const spot = n1.mul(0.6).add(n2.mul(0.4)).sub(0.5).toVar()
      const wet = stepBl(at.raw.w.mul(1.25).add(spot.mul(0.9)), 0.22, 0.62).toVar()
      // 원본의 문턱(0.62~0.8)을 그대로 쓰면 웹의 구운 잡음에서는 물이 원본보다 넓고 가장자리가 칼로 자른 듯하다
      const water = stepBl(at.raw.w.mul(1.1).add(spot.mul(1.5)), 0.66, 0.9).toVar()
      /** 줄눈이 화소를 덮는 비율. 고인 물이 얕아 돌 사이의 골이 물 위로 드러나 보인다 */
      const seam = float(0).toVar()
      const q = at.uv.mul(UV.lane).toVar()
      const { u, v, pu, pv } = axesOf(q, gx, gy)
      const far = smoothstep(0.04, 0.14, pu.mul(pv).sqrt()).toVar()
      If(is(SLAB.sett3), () => {
        const [w, h] = [0.19, 0.115]
        const side = q.y.sub(20)
        const bay = 1.55
        const x = side.div(bay).fract().sub(0.5).mul(bay)
        const along = q.x.add(at.par.x.mul(0.62).mul(x).mul(x)).add(n0.sub(0.5).mul(0.3)).add(n2.sub(0.5).mul(0.022))
        const b = bond(vec2(side.add(62), along.add(8)), w, h, 0.5, 0.9, 13)
        const rv = another(b.r)
        c.assign(mix(c, second, mix(on(b.r.x.greaterThan(0.55)), float(0.45), far)))
        c.assign(mix(c, c.mul(1.32), on(b.r.y.greaterThan(0.86)).mul(far.oneMinus())))
        c.mulAssign(
          mix(rv.mul(0.48).add(0.76), float(1), far)
            .mul(mix(float(1), n3.mul(0.56).add(0.72), near))
            .mul(n1.mul(0.34).add(0.82))
            .mul(n2.mul(0.22).add(0.88)),
        )
        const joint = joints(b, w, h, n2.mul(0.014).add(0.026), pv, pu).toVar()
        c.assign(mix(c, mix(vec3(0.04, 0.037, 0.033), vec3(0.095, 0.085, 0.07), stepBl(n1, 0.45, 0.7)), joint))
        c.mulAssign(stepBl(n0, 0.56, 0.74).mul(0.34).oneMinus())
        out.rough.assign(mix(saturate(float(0.62).sub(n1.mul(0.1)).add(joint.mul(0.16))), float(0.3), wet))
        out.spec.assign(0.8)
        // 블록 하나하나가 볼록해 젖은 길에서는 돌마다 하늘 조각이 맺힌다. 화소보다 작아지면 거칠기로 바꾼다
        const seen = smoothstep(0.02, 0.07, max(pu, pv)).oneMinus().toVar()
        const edge = u
          .mul(dome(b.fy, h, 0.034, 0.013))
          .add(v.mul(dome(b.fx, w, 0.034, 0.013)))
          .mul(seen)
        out.slope.assign(edge.add(tilt(b.r, 0.075, far)))
        seam.assign(joint)
        out.rough.addAssign(seen.oneMinus().mul(wet).mul(0.1))
      }).Else(() => {
        const code = at.par.x.mul(255).round()
        const diamond = on(code.greaterThan(127.5)).toVar()
        const size = code.mod(128).div(200).max(0.1).toVar()
        const b = bond(q, size, size, 0, 0, 17)
        const rv = another(b.r)
        // 마름모 띠: 14장마다 두 방향의 대각선이 지난다
        const d1 = b.row.add(b.col).mod(14)
        const d2 = b.col.sub(b.row).mod(14)
        const strip = saturate(on(d1.lessThan(1.5)).add(on(d2.lessThan(1.5))))
        const core = on(d1.sub(7.5).abs().lessThan(2)).mul(on(d2.sub(7.5).abs().lessThan(2)))
        const plain = mix(c, second, mix(on(b.r.x.greaterThan(0.66)).mul(0.75), float(0.26), far))
        const field = c.mul(mix(vec3(1), vec3(0.86, 0.81, 0.78), on(b.r.x.greaterThan(0.8)))).mul(mix(vec3(1), vec3(0.73, 0.66, 0.63), core))
        const woven = mix(field, second.mul(b.r.y.mul(0.22).add(0.86)), strip.mul(0.85))
        c.assign(mix(plain, woven, diamond))
        c.mulAssign(mix(rv.mul(0.2).add(0.9), float(1), far).mul(tint(L.granite, 0.5).mul(0.5).add(0.5)).mul(n1.mul(0.3).add(0.84)).mul(n2.mul(0.14).add(0.92)))
        const joint = joints(b, size, size, n2.mul(0.004).add(0.009), pu, pv).toVar()
        // 줄눈 옆 1cm는 때가 앉아 어둡다. 줄눈 자체가 화소보다 가늘어진 뒤에도 판의 윤곽이 남는 까닭이다
        c.mulAssign(joints(b, size, size, float(0.03), pu, pv).mul(0.24).oneMinus())
        c.assign(mix(c, mix(vec3(0.05, 0.046, 0.041), vec3(0.13, 0.12, 0.105), stepBl(n1, 0.4, 0.7)), joint.mul(0.92)))
        const gum = voro(P, 2.9)
        c.assign(
          mix(
            c,
            vec3(0.04, 0.038, 0.036),
            line(gum.z.div(2.9), float(0.04), max(pu, pv))
              .mul(on(gum.x.greaterThan(0.55)))
              .mul(0.72),
          ),
        )
        const stain = stepBl(n0.mul(0.6).add(n1.mul(0.4)), 0.5, 0.68)
        c.mulAssign(
          stain
            .mul(0.3)
            .oneMinus()
            .mul(stepBl(n2, 0.57, 0.68).mul(0.2).oneMinus()),
        )
        out.rough.assign(mix(saturate(float(0.64).add(b.r.y.mul(0.1)).sub(n1.mul(0.1)).add(joint.mul(0.15))), float(0.24), wet))
        out.spec.assign(0.6)
        out.slope.assign(tilt(b.r, 0.024, far))
        seam.assign(joint)
      })
      const pool = water.mul(seam.mul(0.9).oneMinus()).toVar()
      c.mulAssign(wet.mul(0.46).oneMinus())
      out.rough.assign(mix(out.rough, float(0.06), pool))
      out.slope.mulAssign(pool.mul(0.82).oneMinus())
      out.spec.assign(mix(out.spec, float(1), max(wet.mul(0.5), pool)))
    },
    mirror ? 0 : 0.45,
  )
  if (!mirror) return m
  // 반사를 재질의 거울면 대신 직접 더한다. 재질 쪽은 하늘빛 부피만 알아 길 끝의 하늘을 비추지 못한다
  const slope = property('vec2', 'zGroundSlope')
  const rough = property('float', 'zGroundRough')
  const spec = property('float', 'zGroundSpec')
  m.emissiveNode = (m.emissiveNode as unknown as N).add(mirror.reflection(slope, rough, spec.mul(0.04))) as never
  return m
}
