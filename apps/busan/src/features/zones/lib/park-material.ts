import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { If, abs, cameraPosition, float, floor, fract, max, mix, positionWorld, saturate, smoothstep, vec2, vec3 } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { blades } from './blade-material'
import { createGround, crease, on, stepBl } from './ground-base'
import { another, bond, tilt, type Bond } from './stone-bond'
import { LAYER as L, line, noise, type Surfaces } from './surfaces'
import { fwidth } from './nodes'
import { lifted } from './picture-material'
import { PARK, UV, zoneAttributes } from './vertex'
import type { ZoneLight } from './zone-light'

/**
 * 북항 친수공원의 바닥. lib_park_mats.py의 slab·lawn·apron·curb.
 * pk:slab  uv (길 방향, 물가에서 거리) / 400, col 첫 색(a가 1이면 물가 산책로), par 둘째 색 셋과 셋째 색의 밝기(모두 제곱근 부호화)
 * pk:lawn  uv (누런 정도 / 4, 가장자리까지 거리 / 16)
 * pk:apron uv (안벽을 따라 + 10, 안벽에서 안쪽으로 + 30) / 400, par.x 물 고임
 * pk:curb  col 노랑·검정, par.x 난수
 * pk:path  uv (길 가운데에서 옆으로 + 10, 길을 따라) / 400, col 첫 벽돌, par.yzw 둘째 벽돌
 */
export const createParkMaterial = (s: Surfaces, light: ZoneLight) =>
  createGround('zone-park-ground', s, light, ({ at, is, P, gx, gy, px, near, n0, n1, n2, n3, tint }, out) => {
    const c = out.color
    const far = smoothstep(0.05, 0.2, gx.length().mul(gy.length()).sqrt()).toVar()
    // 줄눈마다 제 방향의 화소 크기로 덮임을 잰다. 긴 쪽 하나로 재면 멀리 뻗는 줄눈까지 몇 m 앞에서 사라진다
    const du = fwidth(at.uv).mul(UV.lane).toVar()
    const joints = (b: Bond, w: number, h: number, wide: number) =>
      max(line(b.fx.min(b.fx.negate().add(w)), float(wide), du.x), line(b.fy.min(b.fy.negate().add(h)), float(wide), du.y))
    If(is(PARK['pk:slab']), () => {
      const q = at.uv.mul(UV.lane)
      const canal = on(at.raw.w.greaterThan(0.5)).toVar()
      const b = bond(q, 0.6, 0.3, 0.5, 0, 19)
      // 웹의 저녁 해는 원본보다 푸른 몫이 적어 화강석이 누렇게 뜬다. 원본 화면에 맞춰 푸른 쪽을 올린 값
      const cool = vec3(0.95, 1.04, 1.16)
      const second = at.par.xyz.mul(at.par.xyz).mul(cool)
      c.mulAssign(cool)
      const third = vec3(0.92, 0.96, 0.99).mul(at.par.w.mul(at.par.w))
      c.assign(mix(mix(c, second, mix(on(b.r.x.greaterThan(0.6)), float(0.4), far)), third, mix(on(b.r.x.greaterThan(0.88)), float(0.12), far)))
      const band = saturate(on(q.y.lessThan(0.9)).add(on(q.y.greaterThan(5.1)).mul(on(q.y.lessThan(5.7))))).mul(canal)
      c.assign(mix(c, second.mul(0.46), band))
      c.mulAssign(
        mix(another(b.r).mul(0.3).add(0.82), float(1), far)
          .mul(tint(L.granite, 0.5).mul(0.8).add(0.2))
          .mul(mix(float(1), noise('w', P, 95).mul(0.7).add(0.65), near))
          .mul(n1.mul(0.36).add(0.8))
          .mul(n2.mul(0.2).add(0.9)),
      )
      const joint = joints(b, 0.6, 0.3, 0.014).toVar()
      c.mulAssign(stepBl(b.edge, 0.024, 0.005).mul(joint.oneMinus()).mul(0.3).mul(far.oneMinus()).oneMinus())
      c.assign(mix(c, mix(vec3(0.042, 0.039, 0.034), vec3(0.034, 0.039, 0.021), stepBl(n1, 0.5, 0.7)), joint))
      const slot = line(abs(q.y.sub(5.4)), float(0.02), px).mul(canal)
      const dry = stepBl(n0.mul(0.6).add(n1.mul(0.4)), 0.5, 0.66)
      c.mulAssign(dry.mul(0.26).oneMinus().mul(slot.mul(0.92).oneMinus()))
      out.rough.assign(saturate(float(0.74).sub(n1.mul(0.1)).add(joint.mul(0.12))))
      out.spec.assign(0.68)
      // 해가 낮아 기울기 0.01이면 돌마다 밝기가 16%씩 달라진다
      out.slope.assign(tilt(b.r, 0.01, far))
    })
      .ElseIf(is(PARK['pk:lawn']), () => {
        const yellow = at.uv.x.mul(4).toVar()
        const edge = at.uv.y.mul(16).toVar()
        const size = s.sizeOf(L.grass)
        const y = saturate(yellow.min(1).mul(0.72).add(n2.sub(0.5).mul(0.45)).add(n1.sub(0.5).mul(0.3)).add(0.02))
        // 60m 안은 풀잎(blade-field.ts)이 덮는다. 발밑은 잎 사이로 흙과 마른 잎이 보여 어둡고, 비스듬히 보는 곳부터는 풀빛이다
        const d = positionWorld.sub(cameraPosition).length()
        const under = smoothstep(5, 26, d.div(blades.reach)).oneMinus().toVar()
        const grain = mix(tint(L.grass, size).mul(0.8).add(0.25), float(1), far.mul(0.6))
        const turf = mix(vec3(0.026, 0.043, 0.0088), vec3(0.082, 0.066, 0.023), y)
          .mul(grain)
          .mul(n1.mul(0.5).add(0.76))
          .mul(n2.mul(0.5).add(0.75))
        const thatch = mix(vec3(0.022, 0.034, 0.009), vec3(0.066, 0.068, 0.023), y.mul(0.5).add(noise('w', P, 60).mul(0.5)))
        c.assign(mix(turf, thatch, under.mul(0.92)))
        const soil = vec3(0.15, 0.126, 0.094).mul(tint(L.dirt, 2))
        const worn = stepBl(edge.add(n2.sub(0.5).mul(0.5)), 0.26, 0.05).mul(0.7)
        const trail = stepBl(saturate(yellow.sub(0.8).div(1.75)).add(n2.sub(0.5).mul(0.5)).add(n3.sub(0.5).mul(0.4)), 0.34, 0.86).mul(0.6)
        c.assign(mix(c, soil, max(worn, trail)))
        out.rough.assign(0.95)
        out.spec.assign(0.1)
        // 서 있는 잎이 낮은 해를 옆으로 받는 몫. 평평한 땅으로 두면 해가 7도라 거의 받지 못한다
        const up = grain.mul(n2.mul(0.7).add(0.65)).mul(under.mul(0.8).oneMinus()).mul(0.24)
        out.slope.assign(s.relief(P.div(size), float(L.grass), gx.div(size), gy.div(size)).mul(0.6).add(vec2(world.sunDir.x.negate(), world.sunDir.z).mul(up)))
      })
      .ElseIf(is(PARK['pk:apron']), () => {
        const q = at.uv.mul(UV.lane).sub(vec2(10, 30)).toVar()
        const size = s.sizeOf(L.cracked)
        const cell = q.div(5).add(16)
        const f = abs(fract(cell).sub(0.5)).oneMinus().sub(0.5).mul(5)
        const joint = max(line(f.x, float(0.028), du.x), line(f.y, float(0.028), du.y))
        const panel = fract(floor(cell.x).mul(0.618).add(floor(cell.y).mul(0.377)))
        c.mulAssign(
          tint(L.cracked, size)
            .mul(0.85)
            .add(0.15)
            .mul(panel.mul(0.2).add(0.78))
            .mul(n0.mul(0.44).add(0.76))
            .mul(n1.mul(0.46).add(0.76))
            .mul(n2.mul(0.28).add(0.86)),
        )
        c.assign(mix(c, vec3(0.04, 0.038, 0.034), joint))
        c.mulAssign(
          stepBl(n0.mul(0.5).add(n1.mul(0.5)), 0.57, 0.7)
            .mul(0.48)
            .oneMinus(),
        )
        c.mulAssign(
          line(crease(P.add(vec2(n1, n2).sub(0.5).mul(0.8)), 0.24, px), float(0.02), px)
            .mul(stepBl(n0, 0.48, 0.58))
            .mul(0.7)
            .oneMinus(),
        )
        const pn = noise('x', P, 0.27).mul(0.74).add(n1.mul(0.2)).add(n2.mul(0.06))
        const wet = stepBl(pn, 0.605, 0.655).mul(at.par.x)
        const pool = stepBl(pn, 0.662, 0.672).mul(at.par.x).toVar()
        c.mulAssign(wet.mul(0.42).oneMinus().mul(pool.mul(0.45).oneMinus()))
        out.rough.assign(mix(float(0.86).sub(wet.mul(0.25)), float(0.03), pool))
        out.spec.assign(mix(float(0.56), float(1), pool))
        out.slope.assign(s.relief(P.div(size), float(L.cracked), gx.div(size), gy.div(size)).mul(pool.oneMinus().mul(0.7)))
      })
      .ElseIf(is(PARK['pk:path']), () => {
        // 벽돌 길: 20 x 10cm 벽돌을 길에 가로로 놓았다
        const b = bond(at.uv.mul(UV.lane), 0.2, 0.1, 0.5, 0, 23)
        const c2 = at.par.yzw.mul(at.par.yzw)
        c.assign(mix(c, c2, mix(on(b.r.y.greaterThan(0.62)), float(0.38), far)))
        c.mulAssign(
          mix(another(b.r).mul(0.4).add(0.8), float(1), far)
            .mul(tint(L.concrete8, s.sizeOf(L.concrete8)).mul(0.65).add(0.35))
            .mul(n1.mul(0.3).add(0.84)),
        )
        const joint = joints(b, 0.2, 0.1, 0.009).toVar()
        c.assign(mix(c, mix(vec3(0.05, 0.047, 0.042), vec3(0.15, 0.128, 0.096), stepBl(n1, 0.35, 0.75)), joint))
        c.mulAssign(mix(stepBl(b.edge, 0.016, 0.004).mul(joint.oneMinus()).mul(0.35), float(0.2), far).oneMinus())
        c.mulAssign(
          stepBl(n0.mul(0.5).add(n2.mul(0.5)), 0.54, 0.7)
            .mul(0.24)
            .oneMinus(),
        )
        out.rough.assign(saturate(float(0.84).sub(n1.mul(0.12)).add(joint.mul(0.1))))
        out.slope.assign(tilt(b.r, 0.025, far))
      })
      .Else(() => {
        // 안벽 턱의 노란·검은 페인트: 벗겨진 자리에 콘크리트가 드러난다
        const w = vec2(P.x.add(P.y.mul(0.7)), P.y.sub(P.x.mul(0.7)).add(positionWorld.y))
        const flake = noise('z', w, 2.2)
          .mul(0.5)
          .add(noise('w', w, 11).mul(0.2))
          .add(noise('y', w, 0.7).mul(0.2))
          .add(at.par.x.sub(0.5).mul(0.08))
        const chip = stepBl(flake, 0.585, 0.615).toVar()
        const conc = vec3(0.235, 0.215, 0.185).mul(noise('w', w, 48).mul(0.6).add(0.7))
        const paint = mix(c, vec3(0.12, 0.095, 0.065), stepBl(n1, 0.56, 0.74).mul(0.45))
          .mul(n1.mul(0.5).add(0.72))
          .mul(noise('w', w, 48).mul(0.32).add(0.84))
        c.assign(mix(paint, conc, chip))
        out.rough.assign(mix(float(0.58), float(0.9), chip))
      })
  })

/** 안벽의 물때(pk:tide): 아래는 검푸른 이끼, 위는 갈색 얼룩이 들쭉날쭉 사라진다. uv.x는 안벽을 따라 잰 거리 / 400. */
export const createTideMaterial = (_s: Surfaces, light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-tide-decal'
  const at = zoneAttributes()
  const along = at.uv.x.mul(UV.lane)
  const w = vec2(along, positionWorld.y)
  const n1 = noise('y', w, 0.9)
  const n2 = noise('z', vec2(along.mul(3.2), positionWorld.y.mul(0.7)), 1)
  const z = positionWorld.y.add(n1.sub(0.5).mul(0.75)).add(n2.sub(0.5).mul(0.55)).toVar()
  const c = mix(vec3(0.105, 0.088, 0.062).mul(n2.mul(0.8).add(0.6)), vec3(0.022, 0.027, 0.015), stepBl(z, 1.05, 0.55)).toVar('zTideColor')
  m.colorNode = c
  m.opacityNode = stepBl(z, 1.95, 0.75).mul(0.9)
  m.roughnessNode = mix(float(0.85), float(0.35), stepBl(z, 1.1, 0.6))
  m.positionNode = lifted(0.002)
  m.transparent = true
  m.depthWrite = false
  light.apply(m, c)
  return m
}
