import { MeshPhysicalNodeMaterial, Vector3 } from 'three/webgpu'
import { stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  abs,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  max,
  mix,
  positionWorld,
  saturate,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { normalWorldGeometry, property } from './nodes'
import { LAYER as L, line, noise, tiltNormal, type Surfaces } from './surfaces'
import { UV, zoneAttributes } from './vertex'
import type { ZoneLight } from './zone-light'

/**
 * 마른 모래에 곱하는 색(끄려면 1). 해가 2배가 된 뒤 한낮 눈높이의 모래가 화면 값 (238, 223, 205)까지 떠서 측광이 한도까지 닫았다.
 * 사진(gwangalli·haeundae의 볕 든 모래)은 누런 황토색 (210, 186, 162)쯤이다
 */
export const sandTone = uniform(new Vector3(0.78, 0.74, 0.74))

/** 백사장. uv에 (물가까지 거리 + 100, 산책로 턱까지 거리)가 들어 있다. lib_hero_mats.py의 sand(). */
export const createSandMaterial = (s: Surfaces, light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-sand'
  const at = zoneAttributes()
  const rough = property('float', 'zSandRough')
  const slope = property('vec2', 'zSandSlope')
  const color = Fn(() => {
    const P = vec2(positionWorld.x, positionWorld.z.negate()).toVar()
    const gx = dFdx(P)
    const gy = dFdy(P)
    const px = max(gx.length(), gy.length()).toVar()
    const dist = positionWorld.sub(cameraPosition).length().toVar()
    const near = smoothstep(6, 40, dist).oneMinus().toVar()
    const d = at.uv.x.mul(UV.wall).sub(100).toVar()
    const n0 = noise('x', P, 0.05).toVar()
    const n1 = noise('y', P, 0.42).toVar()
    const n2 = noise('z', P, 3.2)
    const e = d.add(n0.sub(0.5).mul(2.4)).add(n1.sub(0.5)).toVar()
    // 수십 m 위에서 보면 젖은 모래는 검은 띠가 아니라 하늘을 비추는 매끈한 띠다. 걷는 눈높이에서는 발밑까지 어두운 젖은 모래로 둔다.
    // 높이의 구간은 바다가 항공 물빛으로 넘어가는 구간(sea.ts의 eyeColor)과 같다
    const above = smoothstep(18, 60, cameraPosition.y.sub(positionWorld.y)).toVar()
    // 젖은 자리의 테두리는 물결이 닿은 만큼 들쭉날쭉하다. 내려다보면 그 모양이 훤히 보여 크게 흔든다
    const swash = d.add(n0.sub(0.5).mul(4.5)).add(n1.sub(0.5).mul(2.6)).toVar()
    const wet = mix(stepBl(e, 6.4, 3.6), stepBl(swash, 7.8, 5), above).toVar()
    const damp = mix(stepBl(e, 15, 5), stepBl(swash, 21, 7), above)
    const film = stepBl(e, 3.6, 1.4).toVar()
    const grain = mix(float(0.5), noise('w', P, 420), near)
    const peb = mix(float(0.5), noise('w', P, 110), near)
    const mott = noise('z', P, 24)
    const t = s.tint(P.div(2), L.sand)
    // 발자국 그림을 다른 배율과 방향으로 겹쳐 9m 되풀이를 숨긴다
    const rot = (q: N): N => vec2(q.x.mul(0.78).sub(q.y.mul(0.63)), q.x.mul(0.63).add(q.y.mul(0.78)))
    const h1 = s.shade(P.div(9), L.sandStep).div(2.5)
    const dry = vec3(0.48, 0.372, 0.254)
      .mul(mix(vec3(1), t, 0.95))
      .mul(n1.mul(0.12).add(0.94))
      .mul(grain.mul(0.56).add(0.72))
      .mul(peb.mul(0.7).add(0.65))
      .mul(mott.mul(0.5).add(0.75))
      .toVar()
    // 원본의 항공 화각은 눈높이 모래가 아니라 도시의 밝은 모래를 썼다
    dry.mulAssign(mix(vec3(1), vec3(1.15, 1.16, 1.12), above))
    dry.mulAssign(sandTone)
    const pit = stepBl(h1.sub(0.66), -0.1, 0.02)
    dry.mulAssign(pit.mul(0.16).add(0.86))
    const comb = sin(d.mul(46).add(n1.sub(0.5).mul(3)))
    const c = mix(dry, dry.mul(vec3(0.7, 0.66, 0.62)), damp).toVar()
    const soaked = vec3(0.15, 0.112, 0.078).mul(n1.mul(0.3).add(0.85)).mul(grain.mul(0.3).add(0.85))
    // 위에서 본 젖은 띠: 바깥은 물이 빠진 어두운 모래, 물가 쪽은 하늘이 얇게 비치는 물막이다
    const sheen = stepBl(swash.add(n2.sub(0.5).mul(1.2)), 5, 2)
    const fromAbove = mix(vec3(0.262, 0.2, 0.157).mul(n1.mul(0.3).add(0.85)), vec3(0.37, 0.345, 0.33), sheen)
    c.assign(mix(c, mix(soaked, fromAbove, above), wet))
    // 만조선의 부스러기와 조개껍데기
    const wrack = stepBl(abs(e.sub(6.4).sub(n1.sub(0.5).mul(2))), 0.55, 0.1).mul(stepBl(noise('z', P, 5), 0.55, 0.66))
    c.assign(mix(c, vec3(0.055, 0.046, 0.03), wrack.mul(0.75)))
    const shell = maps.voro.sample(P.mul(3.1 / 24))
    const chip = line(shell.z.div(3.1), shell.y.mul(0.02).add(0.008), px)
      .mul(stepBl(shell.x, 0.9, 0.93))
      .mul(stepBl(noise('y', P, 0.5), 0.45, 0.6))
      .mul(stepBl(px, 0.012, 0.004))
    c.assign(mix(c, mix(vec3(0.62, 0.57, 0.5), vec3(0.16, 0.13, 0.1), stepBl(shell.y, 0.6, 0.61)), chip))
    // 물러간 물결의 거품 줄
    const fl = noise('z', P, 2.4)
    const f1 = stepBl(abs(d.sub(1.5).sub(n0.sub(0.5).mul(3)).sub(n1.sub(0.5).mul(1.6))), 0.28, 0.04).mul(stepBl(fl, 0.42, 0.58))
    const f2 = stepBl(d, 1.3, 0.1)
      .mul(stepBl(fl, 0.36, 0.56))
      .mul(stepBl(noise('z', P, 9), 0.42, 0.6))
    const foam = saturate(f1.mul(0.8).add(f2.mul(0.9)))
    c.assign(mix(c, vec3(0.7, 0.71, 0.7), foam))
    rough.assign(mix(mix(mix(float(0.92), float(0.42), wet), float(0.16), film), float(0.7), foam))
    const k = s.slopeOf(L.sandStep)
    const a = s.relief(P.div(9), float(L.sandStep))
    const b = s.relief(rot(P).div(6.3), float(L.sandStep))
    const wind = noise('y', P, 0.11)
    const fine = vec2(noise('w', P, 60), noise('w', P.add(5.3), 60))
      .sub(0.5)
      .mul(0.5)
      .mul(near)
    slope.assign(
      a
        .mul(0.62)
        .add(vec2(b.x.mul(0.78).add(b.y.mul(0.63)), b.y.mul(0.78).sub(b.x.mul(0.63))).mul(0.5))
        .mul(k)
        .add(fine)
        .add(
          vec2(
            comb
              .mul(0.05)
              .mul(stepBl(wind, 0.5, 0.62))
              .mul(near),
            0,
          ),
        )
        .mul(wet.mul(0.9).oneMinus())
        .mul(n2.mul(0.5).add(0.75)),
    )
    return c
  })().toVar('zSandColor')
  m.colorNode = color
  m.roughnessNode = rough
  m.specularColorNode = vec3(0.6)
  // 젖은 띠가 노을 진 지평선을 거울처럼 비춰 흰 줄로 타지 않게 한다
  m.specularIntensityNode = float(0.3)
  m.normalNode = tiltNormal(normalWorldGeometry, vec3(1, 0, 0), vec3(0, 0, -1), slope)
  light.apply(m, color)
  return m
}
