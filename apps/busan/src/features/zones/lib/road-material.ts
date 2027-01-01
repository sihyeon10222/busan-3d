import { hash3 } from '../../../shared/tsl/math'
import { If, abs, float, floor, fract, mix, saturate, select, uint, uvec3, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { createGround, crease, on, stepBl, voro } from './ground-base'
import { LAYER as L, line, type Surfaces } from './surfaces'
import { GROUND, UV } from './vertex'
import type { ZoneLight } from './zone-light'

/** 43m쯤마다 달라지는 차로별 포장의 밝기, 차로 사이의 시공 이음, 타르로 메운 가로·세로 줄. 곱할 값을 돌려준다. */
const widePattern = (q: N, hw: N, lw: N, n0: N, n1: N, alley: N, px: N): N => {
  const lane = floor(q.y.add(hw).div(lw)).add(8).toVar()
  const wobble = n1.sub(0.5).toVar()
  const seg = hash3(uvec3(uint(lane), uint(floor(q.x.div(43).add(lane.mul(0.37))).add(4)), uint(31))).x
  const across = abs(fract(q.y.add(hw).div(lw)).sub(0.5)).mul(lw)
  const seam = stepBl(across.sub(lw.mul(0.5)).add(0.055).add(wobble.mul(0.05)), 0, 0.03).mul(alley.oneMinus())
  const tx = q.x.add(wobble.mul(2.2)).div(11).add(8)
  const cut = line(abs(fract(tx).sub(0.5)).mul(11), float(0.07), px).mul(
    select(hash3(uvec3(uint(floor(tx)), uint(lane), uint(7))).x.greaterThan(0.45), float(1), float(0)),
  )
  const long = line(abs(q.y.add(wobble.mul(1.6)).add(1.1)), float(0.06), px).mul(stepBl(n0, 0.48, 0.56))
  const skid = stepBl(abs(across.sub(0.78)), 0.12, 0.05).mul(stepBl(n0.mul(0.6).add(n1.mul(0.4)), 0.6, 0.7))
  return seg
    .mul(0.42)
    .add(0.8)
    .mul(seam.mul(0.35).oneMinus())
    .mul(saturate(cut.add(long)).mul(0.78).oneMinus())
    .mul(skid.mul(0.35).oneMinus())
}

/**
 * 아스팔트 차도와 시멘트 골목. uv는 (길 방향 거리, 중심선에서 옆 거리).
 * wide(asphalt2)는 넓은 교차로용이다. 차로마다 다른 포장, 짙은 바퀴 자국과 기름 띠, 타르로 메운 균열처럼 멀리서도 남는 무늬를 더한다.
 */
export const createRoadMaterial = (s: Surfaces, light: ZoneLight, wide = false) =>
  createGround(
    wide ? 'zone-wide-road' : 'zone-road',
    s,
    light,
    ({ at, is, P, gx, gy, px, near, n0, n1, n2, n3, tint }, out) => {
      If(is(wide ? GROUND.asphalt2 : GROUND.asphalt), () => {
        const al = on(at.par.x.greaterThan(0.12)).toVar()
        const hw = at.par.y.mul(12.75)
        const ln = at.par.z.mul(12.75).round().max(1)
        const q = at.uv.mul(UV.lane).sub(vec2(0, 20)).toVar()
        const layer = mix(float(L.asphalt4), float(L.asphalt2), al)
        const size = mix(float(s.sizeOf(L.asphalt4)), float(s.sizeOf(L.asphalt2)), al).toVar()
        const t = tint(layer, size).toVar()
        // 골재: 밝은 돌과 검은 틈
        const v = voro(P, 110)
        const agg = mix(float(0.76), mix(v.x.mul(0.3).add(0.74), float(1.75), stepBl(v.x, 0.6, 0.95)).mul(stepBl(v.z, 0.45, 0.85).mul(0.38).oneMinus()), near)
        const c = mix(vec3(0.104, 0.096, 0.086), vec3(0.16, 0.148, 0.131), al)
          .mul(n0.mul(0.44).add(0.78))
          .mul(t.pow(1.35))
          .mul(agg)
          .mul(n1.mul(0.32).add(0.84))
          .mul(n3.mul(0.28).add(0.86))
          .toVar()
        // 바퀴가 지나는 두 줄은 밝고 매끈하고, 그 사이에 기름이 떨어진다
        const lw = hw.mul(2).div(ln).max(1)
        const f = abs(fract(q.y.add(hw).div(lw)).sub(0.5).mul(lw))
          .add(n0.sub(0.5).mul(0.35))
          .toVar()
        const track = stepBl(abs(f.sub(0.78)), 0.42, 0.08)
          .mul(al.mul(0.55).oneMinus())
          .toVar()
        const oil = stepBl(f, 0.34, 0)
          .mul(stepBl(n1, 0.4, 0.62))
          .mul(al.mul(0.4).oneMinus())
          .toVar()
        c.mulAssign(
          track
            .mul(wide ? 0.5 : 0.26)
            .add(1)
            .mul(oil.mul(wide ? 0.42 : 0.36).oneMinus()),
        )
        if (wide) c.mulAssign(widePattern(q, hw, lw, n0, n1, al, px))
        const e1 = crease(P.add(vec2(n1, n2).sub(0.5).mul(0.9)), 0.2, px)
        const e2 = crease(P.add(vec2(n2, n3).sub(0.5).mul(0.35)), 0.9, px)
        const crack = saturate(
          line(e1, float(0.02), px)
            .mul(stepBl(n0.add(al.mul(0.1)), 0.5, 0.58))
            .add(
              line(e2, float(0.012), px)
                .mul(stepBl(n1.add(al.mul(0.06)), 0.58, 0.64))
                .mul(0.8),
            ),
        )
        c.mulAssign(crack.mul(0.72).oneMinus())
        // 길가에 몰린 모래와 먼지
        const ed = hw.sub(abs(q.y))
        const dust = saturate(
          stepBl(ed, 1.1, 0.1)
            .mul(stepBl(n1.mul(0.6).add(n2.mul(0.5)), 0.36, 0.66))
            .mul(0.85)
            .add(stepBl(ed, 0.35, 0).mul(0.45)),
        )
        out.color.assign(mix(c, vec3(0.205, 0.18, 0.145).mul(n3.mul(0.6).add(0.7)), dust.mul(0.62)))
        out.rough.assign(saturate(float(0.93).sub(track.mul(0.13)).sub(oil.mul(0.22)).add(t.sub(1).mul(0.06))))
        out.spec.assign(0.44)
        out.slope.assign(
          s
            .relief(P.div(size), layer, gx.div(size), gy.div(size))
            .mul(mix(float(s.slopeOf(L.asphalt4)), float(s.slopeOf(L.asphalt2)), al))
            .mul(track.mul(0.4).oneMinus()),
        )
      }).Else(() => {
        const q = at.uv.mul(UV.lane)
        const size = s.sizeOf(L.cracked)
        const joint = line(
          abs(fract(q.x.div(4)).sub(0.5))
            .oneMinus()
            .sub(0.5)
            .mul(4),
          float(0.03),
          px,
        )
        const wet = stepBl(n0, 0.6, 0.72)
        out.color.assign(
          vec3(0.215, 0.198, 0.174)
            .mul(tint(L.cracked, size))
            .mul(n0.mul(0.44).add(0.7))
            .mul(n1.mul(0.48).add(0.76))
            .mul(n2.mul(0.4).add(0.8))
            .mul(mix(float(1), n3.mul(0.44).add(0.78), near))
            .mul(joint.mul(0.55).oneMinus())
            .mul(wet.mul(0.3).oneMinus()),
        )
        out.rough.assign(float(0.9).sub(wet.mul(0.22)))
        out.spec.assign(0.5)
        out.slope.assign(s.relief(P.div(size), float(L.cracked), gx.div(size), gy.div(size)).mul(s.slopeOf(L.cracked) * 0.8))
      })
    },
    wide ? 0.3 : 1,
  )
