import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { stepBl } from '../../../shared/tsl/math'
import { Fn, If, abs, dFdx, dFdy, float, max, min, mix, positionWorld, saturate, select, uint, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { normalWorldGeometry, property } from './nodes'
import { lifted } from './picture-material'
import { LAYER as L, flatWorld, noise, type Surfaces } from './surfaces'
import { DECAL, UV, zoneAttributes } from './vertex'
import type { ZoneLight } from './zone-light'

/** 비치는 얇은 층: 벽 얼룩, 창 필름, 방충망, 노면 도색, 덧씌운 아스팔트. */
export const createDecalMaterial = (s: Surfaces, light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-decal'
  const at = zoneAttributes()
  const is = (k: number) => at.kind.equal(uint(k))
  const alpha = property('float', 'zDecalAlpha')
  const rough = property('float', 'zDecalRough')
  const color = Fn(() => {
    const c = at.color.toVar()
    const P = positionWorld.xz
    const w = flatWorld(normalWorldGeometry)
    rough.assign(0.88)
    alpha.assign(1)
    If(is(DECAL.stain), () => {
      const kind = at.par.x.mul(255 / 20).round()
      const x = at.uv.x
      const y = at.uv.y
      const X = x.mul(at.raw.x).mul(2.55)
      const Y = y.mul(at.raw.y).mul(12.75)
      const sv = at.par.z.mul(71)
      const K = (i: number): N => select(kind.equal(i), float(1), float(0))
      const strands = noise('z', vec2(X.mul(26).add(sv), Y.mul(0.9)), 1).toVar()
      const fine = noise('z', vec2(X.mul(70).add(sv), Y.mul(2.2)), 1).toVar()
      const edge = stepBl(abs(x.sub(0.5)), 0.5, 0.16)
      const run = edge
        .mul(stepBl(y, 0, 0.75))
        .mul(stepBl(y.oneMinus(), -0.02, 0.03))
        .mul(stepBl(strands.mul(0.75).add(fine.mul(0.25)), 0.4, 0.66))
      const blot = noise('z', vec2(X.add(sv), Y), 5)
      const peel = stepBl(blot, 0.53, 0.555).mul(stepBl(max(abs(x.sub(0.5)), abs(y.sub(0.5))), 0.5, 0.34))
      const low = stepBl(y, 1, 0.05).mul(stepBl(noise('z', vec2(X.mul(2).add(sv), Y.mul(3)), 2), 0.3, 0.66))
      const grease = edge.mul(stepBl(y, 0, 0.5)).mul(strands.mul(0.65).add(0.35))
      alpha.assign(
        saturate(
          saturate(K(0).add(K(1)).add(K(2)).add(K(3)))
            .mul(run)
            .mul(1.15)
            .add(K(4).mul(peel))
            .add(K(5).mul(grease))
            .add(K(6).mul(low).mul(0.8)),
        ).mul(saturate(at.par.y.mul(1.75))),
      )
      let q: N = vec3(0.062, 0.058, 0.05)
      q = mix(q, vec3(0.115, 0.098, 0.076), K(6))
      q = mix(q, vec3(0.06, 0.044, 0.028), K(5))
      q = mix(q, vec3(0.3, 0.285, 0.255).mul(fine.mul(0.4).add(0.8)), K(4))
      q = mix(q, vec3(0.04, 0.05, 0.03), K(2))
      q = mix(q, mix(vec3(0.16, 0.055, 0.018), vec3(0.3, 0.12, 0.04), strands), K(1))
      c.assign(q)
    })
      .ElseIf(is(DECAL.film), () => {
        c.mulAssign(noise('y', w, 3).mul(0.3).add(0.85))
        alpha.assign(at.par.x)
        rough.assign(0.35)
      })
      .ElseIf(is(DECAL.screen), () => {
        c.assign(vec3(0.055, 0.058, 0.062))
        alpha.assign(0.46)
      })
      .ElseIf(is(DECAL.mark), () => {
        // 도색: 골재가 드러난 자리는 빼서 닳아 보이게 한다
        const wear = at.par.x
        const wd = at.par.z.mul(1.02)
        const y = at.uv.y.mul(UV.decal)
        const n1 = noise('y', P, 1.3)
        const n2 = noise('z', P, 9)
        const n3 = noise('w', P, 55)
        const e = min(y, wd.sub(y)).add(n2.sub(0.5).mul(0.01))
        const px = dFdx(P).length().max(dFdy(P).length())
        const grit = n3.mul(0.42).add(n2.mul(0.33)).add(n1.mul(0.3))
        const worn = stepBl(grit, mix(float(0.28), float(0.5), wear), mix(float(0.36), float(0.6), wear))
        alpha.assign(
          stepBl(e, 0, 0.004)
            .max(saturate(px.mul(60).sub(0.5)))
            .mul(mix(worn, wear.mul(0.55).oneMinus(), saturate(px.mul(40)))),
        )
        c.mulAssign(n1.mul(0.3).add(0.8).mul(n2.mul(0.22).add(0.86)).mul(wear.mul(0.18).oneMinus()).mul(0.82))
        rough.assign(0.62)
      })
      .Else(() => {
        const d = at.raw.xy.mul(16)
        const p = at.uv.mul(UV.decal)
        const e = min(min(p.x, d.x.sub(p.x)), min(p.y, d.y.sub(p.y))).add(noise('z', P, 3.5).sub(0.5).mul(0.05))
        const size = s.sizeOf(L.asphalt2)
        const t = s.shade(P.div(size), L.asphalt2, dFdx(P).div(size), dFdy(P).div(size))
        const seal = stepBl(abs(e.sub(0.035)), 0.035, 0.015)
        c.assign(
          mix(vec3(0.062, 0.058, 0.053), vec3(0.112, 0.104, 0.094), at.par.x)
            .mul(t.pow(1.3))
            .mul(noise('w', P, 60).mul(0.56).add(0.72))
            .mul(noise('y', P, 0.7).mul(0.4).add(0.8)),
        )
        c.assign(mix(c, vec3(0.02, 0.02, 0.022), seal.mul(0.8)))
        alpha.assign(stepBl(e, 0, 0.01))
        rough.assign(0.92)
      })
    return c
  })().toVar('zDecalColor')
  m.colorNode = color
  m.opacityNode = alpha
  m.roughnessNode = rough
  m.specularColorNode = vec3(0.6)
  m.positionNode = lifted(0.0015)
  m.transparent = true
  m.depthWrite = false
  // 창에 붙인 필름만 방 안의 면이다
  light.apply(m, color, light.look.recess ? { indoor: is(DECAL.film).select(at.raw.w, float(0)) } : {})
  return m
}
