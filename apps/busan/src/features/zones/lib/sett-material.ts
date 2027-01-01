import { float, max, mix, saturate, smoothstep, vec2, vec3 } from '../../../shared/tsl/tsl'
import { createGround, on, stepBl, voro } from './ground-base'
import { another, bond, tilt } from './stone-bond'
import { line, type Surfaces } from './surfaces'
import { UV } from './vertex'
import type { ZoneLight } from './zone-light'

/**
 * 서면 특화거리의 화강석 블록 차도(20 x 10cm). uv는 (길 방향 거리, 옆 거리 + 20), col 첫 색, par.yzw 둘째 색.
 * par.x가 0보다 크면 그 폭으로 밝고 어두운 줄을 번갈아 깐 횡단보도다. lib_hero_mats2.py의 sett().
 */
export const createSettMaterial = (s: Surfaces, light: ZoneLight) =>
  createGround(
    'zone-sett-ground',
    s,
    light,
    ({ at, P, gx, gy, px, near, n0, n1, n2, n3 }, out) => {
      const q = at.uv.mul(UV.lane).sub(vec2(0, 20)).toVar()
      const stripe = at.par.x.mul(255 / 200)
      const zebra = on(stripe.greaterThan(0.01)).toVar()
      // 줄은 길 가운데가 앞으로 나오는 얕은 부채꼴이다
      const along = q.x.add(mix(q.y.mul(q.y).mul(0.035), float(0), zebra)).add(n1.sub(0.5).mul(0.03))
      const b = bond(vec2(q.y.add(64), along.add(8)), 0.2, 0.1, 0.5, 0.12, 11)
      // 돌이 화소보다 작아지면 섞인 평균으로 넘어간다
      const far = smoothstep(0.035, 0.12, gx.length().mul(gy.length()).sqrt()).toVar()
      const rv = another(b.r)
      const second = at.par.yzw.mul(at.par.yzw)
      const band = on(q.y.div(max(stripe, 0.1)).mod(2).greaterThan(1))
      const mixed = mix(on(b.r.x.greaterThan(0.7)), float(0.3), far)
      const c = out.color
      c.assign(mix(c, second, mix(mixed, band, zebra)))
      c.mulAssign(
        mix(rv.mul(0.52).add(0.74), float(1), far)
          .mul(1.6)
          .mul(mix(float(1), n3.mul(0.44).add(0.78), near))
          .mul(n1.mul(0.34).add(0.82))
          .mul(n2.mul(0.24).add(0.86)),
      )
      // 길을 가로지르는 이음은 넓게 벌어져 있어 멀리서도 점선처럼 보인다
      const joint = max(
        line(b.fy.min(b.fy.negate().add(0.1)), n2.mul(0.004).add(0.007), px),
        line(b.fx.min(b.fx.negate().add(0.2)), n2.mul(0.008).add(0.02), px),
      ).toVar()
      c.assign(mix(c, vec3(0.052, 0.049, 0.044), joint))
      c.mulAssign(mix(float(1), float(0.86), far))
      const track = stepBl(q.y.abs().sub(1.75).add(n1.sub(0.5).mul(0.3)).abs(), 1.05, 0.7)
        .mul(zebra.oneMinus())
        .toVar()
      const oil = stepBl(n0.mul(0.55).add(n1.mul(0.45)), 0.54, 0.7)
      c.mulAssign(track.mul(0.18).oneMinus().mul(oil.mul(0.3).oneMinus()))
      // 껌 자국
      const gum = voro(P, 2.2)
      c.assign(
        mix(
          c,
          vec3(0.04, 0.038, 0.036),
          line(gum.z.div(2.2), float(0.035), px)
            .mul(on(gum.x.greaterThan(0.7)))
            .mul(0.7),
        ),
      )
      out.rough.assign(saturate(float(0.76).sub(track.mul(0.12)).sub(n1.mul(0.1)).add(joint.mul(0.1))))
      out.spec.assign(0.64)
      out.slope.assign(tilt(b.r, 0.07, far).mul(joint.oneMinus()))
    },
    0.45,
  )
