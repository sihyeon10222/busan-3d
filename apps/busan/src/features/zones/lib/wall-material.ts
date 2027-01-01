import { DoubleSide, MeshPhysicalNodeMaterial, Vector4 } from 'three/webgpu'
import { hash3, lum, stepBl } from '../../../shared/tsl/math'
import { Fn, abs, dFdx, dFdy, float, floor, fract, max, mix, saturate, select, step, uint, uniformArray, uvec3, vec2, vec3 } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { frontFacing, normalWorldGeometry, property } from './nodes'
import { LAYER as L, line, noise, tiltNormal, wallFrame, type Surfaces } from './surfaces'
import { UV, zoneAttributes } from './vertex'
import type { ZoneLight } from './zone-light'

/** lib_hero_mats.py의 WALL 표: [그림, 요철 배율, 거칠기, 금속성, 색 변화 세기, 색까지 쓰는지]. vertex.ts의 WALL 차례. */
const TABLE: [number, number, number, number, number, number][] = [
  [L.bricks101, 1, 0.85, 0, 0.85, 1],
  [L.bricks085, 1, 0.85, 0, 0.85, 1],
  [L.facadeTiles, 1, 0.42, 0, 0.75, 0],
  [L.whiteTiles, 1, 0.4, 0, 0.75, 0],
  [L.facadeTiles, 0.8, 0.36, 0, 0.45, 0],
  [L.stucco, 1, 0.92, 0, 0.8, 0],
  [L.plaster, 1, 0.85, 0, 0.85, 0],
  [L.stucco, 0.2, 0.5, 0, 0.3, 0],
  [L.stucco, 0.06, 0.36, 0, 0.2, 0],
  [L.stucco, 0.06, 0.34, 0.3, 0.2, 0],
  [L.stucco, 0.06, 0.36, 0.2, 0.2, 0],
  [L.plaster, 0.1, 0.38, 0.3, 0.25, 0],
  [L.plaster, 0.1, 0.38, 0.4, 0.25, 0],
  [L.graniteA, 1, 0.5, 0, 0.9, 1],
  [L.graniteB, 1, 0.5, 0, 0.9, 1],
  [L.granite, 1, 0.22, 0, 0.7, 1],
  [L.concrete, 1, 0.85, 0, 0.9, 0],
  [L.boxMetal, 1, 0.45, 0.1, 0.6, 0],
  [L.corrugated, 1, 0.55, 0.2, 0.7, 0],
  [L.tiles133, 1, 0.5, 0, 0.9, 1],
  [L.boxMetal, 0.1, 0.4, 0.3, 0.4, 0],
  [L.stucco, 0.1, 0.35, 0.3, 0.2, 0],
]

/** 건물 벽 스물두 종. 그림은 배열에서 고르고 판 이음과 때는 벽을 따라 잰 m 좌표에서 계산한다. */
export const createWallMaterial = (s: Surfaces, light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'zone-wall'
  const at = zoneAttributes()
  const tab = s.table(
    TABLE.map((t) => t[0]),
    (k) => TABLE[k][1],
  )
  const look = uniformArray(TABLE.map((t) => new Vector4(t[2], t[3], t[4], t[5])))
  const rough = property('float', 'zWallRough')
  const metal = property('float', 'zWallMetal')
  const slope = property('vec2', 'zWallSlope')
  const tilt = property('vec2', 'zWallTilt')
  const color = Fn(() => {
    const p = vec2(at.uv.x.mul(UV.wall), at.uv.y.mul(UV.wall).sub(10)).toVar()
    const px = max(dFdx(p).length(), dFdy(p).length()).toVar()
    const du = at.par.x.mul(5.1).toVar()
    const dz = at.par.y.mul(5.1).toVar()
    const jw = at.par.z.mul(0.1275)
    const sd = at.par.w
    const k = look.element(at.kind).toVar()
    const layer = tab.layer.element(at.kind)
    const q = p
      .add(vec2(sd.mul(7.3), sd.mul(3.1)))
      .div(tab.size.element(at.kind))
      .toVar()
    const t = s.pick(q, tab.slot.element(at.kind), k.w).toVar()
    const gray = lum(t).toVar()
    // 한 번 읽어 큰 얼룩(0.22/m)과 중간 얼룩(1.8/m)을 함께 얻는다
    const blot = maps.noise.sample(vec2(p.x.add(sd.mul(91)), p.y.mul(0.8)).mul(0.22 / 4)).toVar()
    const big = blot.x
    const mid = blot.w
    const base = at.color
      .mul(mix(vec3(1), mix(vec3(gray), t, k.w), k.z))
      .mul(big.mul(0.14).add(0.93))
      .mul(mid.mul(0.07).add(0.965))
      .toVar()
    const on = step(0.01, du).toVar()
    const cell = vec2(p.x.div(du.max(0.01)), p.y.div(dz.max(0.01))).toVar()
    const f = abs(fract(cell).sub(0.5)).oneMinus().sub(0.5)
    const joint = max(line(f.x.mul(du), jw, px), line(f.y.mul(dz), jw, px))
      .mul(on)
      .toVar()
    const ids = uvec3(uint(floor(cell.x).add(4096)), uint(floor(cell.y).add(4096)), uint(sd.mul(255).round()))
    const h = hash3(ids).toVar()
    base.mulAssign(h.x.sub(0.5).mul(0.055).mul(on).add(1).mul(joint.mul(0.62).oneMinus()))
    // 줄눈 아래로 옅게 흐른 자국과, 빗물이 바닥에서 튀어 오른 밑동
    const run = noise('z', vec2(p.x.mul(5), p.y.mul(0.25).add(sd.mul(9))), 1)
    const below = stepBl(fract(cell.y).mul(dz), dz.sub(0.28), dz)
      .mul(stepBl(run, 0.52, 0.74))
      .mul(on)
    base.mulAssign(below.mul(0.2).oneMinus())
    const splash = stepBl(p.y, 0.62, 0.02).mul(stepBl(mid.mul(0.6).add(run.mul(0.5)), 0.38, 0.62))
    base.mulAssign(splash.mul(0.42).oneMinus())
    base.mulAssign(mix(vec3(1), vec3(1.06, 1, 0.9), splash.mul(0.5)))
    rough.assign(mix(k.x.add(gray.sub(1).mul(0.12)).add(mid.sub(0.5).mul(0.12)), float(0.9), joint))
    metal.assign(k.y.mul(joint.oneMinus()))
    slope.assign(s.relief(q, layer).mul(tab.slope.element(at.kind)))
    // 판재는 한 장씩 조금 기울어 하늘이 조각조각 비친다
    tilt.assign(
      h.yz
        .sub(0.5)
        .mul(0.012)
        .mul(on)
        .mul(select(k.x.lessThan(0.45), float(1), float(0))),
    )
    // 층 사이 틈으로 보이는 건너편 벽의 안쪽 면. 그리지 않으면 건물을 지나 하늘이 보인다
    return select(frontFacing, base, base.mul(0.04))
  })().toVar('zWallColor')
  m.colorNode = color
  m.roughnessNode = saturate(rough)
  m.metalnessNode = metal
  const fr = wallFrame(normalWorldGeometry)
  m.normalNode = tiltNormal(normalWorldGeometry, fr.t, fr.b, slope.add(tilt))
  light.apply(m, color)
  return m
}
