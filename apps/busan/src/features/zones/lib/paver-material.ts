import { hash3 } from '../../../shared/tsl/math'
import { If, abs, cos, float, floor, fract, min, mix, saturate, sin, smoothstep, uint, uvec3, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { createGround, on, stepBl } from './ground-base'
import { LAYER as L, line, noise, type Surfaces } from './surfaces'
import { GROUND } from './vertex'
import type { ZoneLight } from './zone-light'

const W = 0.2
const H = 0.1

/** 보도블록(I형, 직사각, 산책로의 붉은 벽돌 섞기)과 산책로의 동심원 문양. */
export const createPaverMaterial = (s: Surfaces, light: ZoneLight) =>
  createGround('zone-paver-ground', s, light, ({ at, is, P, gx, gy, px, n0, n1, n2, tint }, out) => {
    const c = out.color
    const c2 = at.par.yzw.mul(at.par.yzw).toVar()
    const ct = tint(L.concrete8, s.sizeOf(L.concrete8)).toVar()
    // 비스듬히 보면 화소가 깊이 쪽으로만 길다. 긴 쪽으로 재면 몇 m 앞에서부터 벽돌이 뭉개진다
    const far = smoothstep(0.035, 0.14, gx.length().mul(gy.length()).sqrt()).toVar()
    If(is(GROUND.paver), () => {
      const a = at.raw.w.mul((255 / 254) * Math.PI)
      const ca = cos(a).toVar()
      const sa = sin(a).toVar()
      const p = vec2(P.x.mul(ca).add(P.y.mul(sa)), P.y.mul(ca).sub(P.x.mul(sa))).toVar()
      const row = floor(p.y.div(H)).toVar()
      const u = p.x.div(W).add(row.mod(2).mul(0.5)).toVar()
      const col = floor(u).toVar()
      const fx = u.sub(col).mul(W).toVar()
      const fy = p.y.div(H).sub(row).mul(H).toVar()
      const ex = min(fx, float(W).sub(fx))
      const ey = min(fy, float(H).sub(fy))
      const e = min(ex, ey).toVar()
      const r = hash3(uvec3(uint(col.add(65536)), uint(row.add(131072)), uint(3))).toVar()
      const rv = fract(r.x.mul(7.13).add(r.z.mul(3.7)))
      const promenade = on(at.par.x.greaterThan(0.59)).toVar()
      const blend = noise('x', P, 0.16).sub(0.5).mul(0.5).add(0.5).add(n1.sub(0.5).mul(0.16)).toVar()
      // 벽돌이 화소보다 작아지면 섞인 비율로 넘어간다
      const zone = mix(stepBl(blend.add(r.x.sub(0.5).mul(0.14)), 0.475, 0.5), smoothstep(0.42, 0.56, blend), far)
      const pick = (x: N, lo: number, mean: number) => mix(on(x.greaterThan(lo)), float(mean), far)
      const mixed = mix(mix(c, c2, zone), mix(vec3(0.3, 0.295, 0.28), c, pick(r.x, 0.5, 0.5)), pick(r.y, 0.86, 0.14))
      c.assign(mix(mix(c, c2, pick(r.y, 0.62, 0.38)), mixed, promenade))
      c.mulAssign(mix(rv.mul(0.4).add(0.8), float(1), far).mul(ct.mul(0.65).add(0.35)).mul(n1.mul(0.3).add(0.84)))
      const joint = line(e, float(0.009), px).toVar()
      c.assign(mix(c, mix(vec3(0.06, 0.056, 0.05), vec3(0.22, 0.185, 0.135), stepBl(n1, 0.35, 0.75)), joint))
      c.mulAssign(mix(stepBl(e, 0.016, 0.004).mul(joint.oneMinus()).mul(0.35), float(0.2), far).oneMinus())
      // 밀려온 모래와 얼룩
      const sandy = stepBl(n1.mul(0.6).add(n0.mul(0.6)), 0.66, 0.82).mul(promenade)
      c.assign(mix(c, vec3(0.4, 0.32, 0.225), sandy.mul(0.55)))
      c.mulAssign(
        stepBl(n0.mul(0.5).add(n2.mul(0.5)), 0.54, 0.7)
          .mul(0.24)
          .oneMinus(),
      )
      out.rough.assign(saturate(float(0.84).sub(n1.mul(0.12)).add(joint.mul(0.1))))
      // 벽돌마다 조금 다른 기울기와 모서리의 둥근 깎임
      const s1 = on(fx.lessThan(W / 2))
        .mul(2)
        .sub(1)
      const s2 = on(fy.lessThan(H / 2))
        .mul(2)
        .sub(1)
      const onX = on(ex.lessThan(ey))
      const local = r.yz
        .sub(0.5)
        .mul(0.05)
        .add(vec2(s1.mul(onX), s2.mul(onX.oneMinus())).mul(stepBl(e, 0.013, 0.003).mul(0.3)))
        .mul(far.oneMinus())
      out.slope.assign(vec2(local.x.mul(ca).sub(local.y.mul(sa)), local.x.mul(sa).add(local.y.mul(ca))))
    }).Else(() => {
      const q = at.uv.mul(40).toVar()
      const R0 = at.par.x.mul(5.1)
      const S = 0.105
      const row = floor(q.x.div(S))
      const nb = floor(row.add(0.5).mul((6.2832 * S) / 0.16)).add(3)
      const u = q.y.div(R0).div(6.2832).mul(nb)
      const e = min(min(fract(q.x.div(S)), fract(q.x.div(S)).oneMinus()).mul(S), min(fract(u), fract(u).oneMinus()).mul(0.16))
      const rv = hash3(uvec3(uint(floor(u).add(8)), uint(row.add(8)), uint(5))).x
      const band = on(abs(fract(q.x.div(R0).mul(4)).sub(0.5)).greaterThan(0.36))
      c.assign(
        mix(c, c2.mul(0.62), band)
          .mul(rv.mul(0.4).add(0.8))
          .mul(ct.mul(0.65).add(0.35))
          .mul(n1.mul(0.3).add(0.84))
          .mul(line(e, float(0.009), px).mul(0.65).oneMinus()),
      )
      out.rough.assign(0.8)
    })
  })
