import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { hash3, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  abs,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  dFdx,
  dFdy,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  modelWorldMatrix,
  positionGeometry,
  positionWorld,
  saturate,
  screenCoordinate,
  select,
  smoothstep,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { movedPosition } from '../../../shared/tsl/motion'
import { blend } from './cliff-blend'
import { fbm } from './fbm'
import { normalWorldGeometry, perMeter, property, vec4 } from './nodes'
import { LAYER as L, line, type Surfaces } from './surfaces'
import { CLIFF, zoneAttributes } from './vertex'
import type { ZoneLight } from './zone-light'

/** 멀리서 랜드마크 절벽 밑으로 내려놓는 가장 큰 깊이(m). 면마다의 몫은 par.x에 있다(zone_tj_seams.py의 under_cliff) */
const SINK = 64

interface Box {
  shade: N
  /** 높이의 기울기(세계 좌표) */
  grad: N
}

/** 그림을 비출 방향: 위에서 보면 y, 동쪽에서 보면 x, 북쪽에서 보면 z */
interface Side {
  top: N
  east: N
}

/**
 * 그림을 비출 방향을 화소마다 하나만 고른다. 법선이 향한 정도를 확률로 삼아 화소와 프레임마다 흩뜨리면 TRAA가 평균내어
 * 세 방향을 섞은 것과 같아 보이고 그림을 읽는 값은 셋에 하나다.
 */
const pickSide = (n: N): Side => {
  const w0 = abs(n).pow(5)
  const w = w0.div(w0.x.add(w0.y).add(w0.z)).toVar()
  const tick = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (frameId % 32) * 5.588)
  const c = screenCoordinate.xy.add(tick)
  const r = c.x.mul(0.06711056).add(c.y.mul(0.00583715)).fract().mul(52.9829189).fract().toVar()
  return { top: r.lessThan(w.y).toVar(), east: r.lessThan(w.y.add(w.x)).toVar() }
}

/** 고른 방향에서 비춘 그림의 밝기와 기울기. scale은 원본의 투영 배율(1/m). */
const box = (s: Surfaces, layer: number, p: N, side: Side, scale: number): Box => {
  const face = (q: N): N => select(side.top, q.xz, select(side.east, q.zy, q.xy))
  const [u, gx, gy] = [face(p), face(dFdx(p)), face(dFdy(p))].map((q) => q.mul(scale).toVar())
  const g = s.relief(u, float(layer), gx, gy).mul(s.slopeOf(layer)).toVar()
  return { shade: s.shade(u, layer, gx, gy), grad: select(side.top, vec3(g.x, 0, g.y), select(side.east, vec3(0, g.y, g.x), vec3(g.x, g.y, 0))) }
}

/**
 * 태종대의 땅과 바위. lib_tj_mats.py의 floor_·rock·stone·conc_·greenroof.
 * tj:floor uv (솔잎이 덮인 정도, 돌이 드러난 정도), par.x 멀리서 랜드마크 절벽 밑으로 숨길 땅, col.a 자갈밭
 * tj:rock  col 색과 다듬은 법선 z(a), par (틈 어두움, 풀 자리, 난수, 면 법선 z)
 * tj:stone col 색과 막돌 쌓기의 줄눈(a), par.z 난수
 * tj:conc  col 색과 낡은 정도(a)
 * tj:block 다듬은 돌 축대(45x30cm). tj:white 등대의 흰 판벽
 * 바위 껍질(tj:rock)과 막돌은 crag-material.ts가 따로 그린다. 여기서는 숲 바닥에 드러난 바위만 그린다
 */
export const createCliffMaterial = (s: Surfaces, light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-cliff'
  const at = zoneAttributes()
  const is = (k: number) => at.kind.equal(uint(k))
  const rough = property('float', 'zCliffRough')
  const grad = property('vec3', 'zCliffGrad')
  const n = normalWorldGeometry
  const color = Fn(() => {
    const p = positionWorld.toVar()
    const P = vec2(p.x, p.z.negate()).toVar()
    const w = pickSide(n)
    const up = abs(n.y).toVar()
    // 비탈에서도 얼룩이 늘어나지 않게 옆면은 높이로 읽는다
    const f = mix(vec2(P.x.add(P.y), p.y), P, smoothstep(0.35, 0.65, up)).toVar()
    const n0 = fbm('x', f, 0.3).toVar()
    const n1 = fbm('y', f, 1.9).toVar()
    const n2 = fbm('z', f, 11).toVar()
    const c = at.color.toVar()
    rough.assign(0.92)
    grad.assign(vec3(0))
    const rock = (base: N, nz: N, dark: N, scale: number, strat: number) => {
      const a = box(s, L.rockA, p, w, 0.36 * scale)
      const b = box(s, L.seaRock, p, w, 0.9 * scale)
      const top = stepBl(nz.add(n1.sub(0.5).mul(0.3)), 0.62, 0.9).toVar()
      const det = mix(a.shade, mix(b.shade, a.shade, 0.45), top.mul(0.6).add(0.2)).clamp(0.22, 2.1)
      const v = base.mul(det.mul(0.82).add(0.22)).mul(n0.mul(0.36).add(0.84)).mul(n2.mul(0.3).add(0.86)).toVar()
      // 층리: 높이를 따라 누렇게 산화한 켜
      const bed = fbm('z', vec2(p.x.mul(0.2).add(p.z.mul(0.2)), p.y.mul(1.5).add(p.x.mul(0.4))), 1)
      const y = p.y.add(n0.sub(0.5).mul(2.4)).add(n1.sub(0.5).mul(1.1)).toVar()
      v.assign(
        mix(
          v,
          v.g.mul(vec3(1.52, 1.02, 0.6)),
          stepBl(bed, 0.52, 0.64)
            .mul(0.7 * strat)
            .mul(stepBl(p.y, 5, 12)),
        ),
      )
      v.assign(mix(v, v.mul(vec3(1.5, 0.92, 0.5)), stepBl(fbm('y', vec2(f.x, f.y.mul(0.3)), 0.8), 0.56, 0.72).mul(0.6)))
      // 지의류, 새 배설물
      const dry = stepBl(y, 6, 11)
      v.assign(
        mix(
          v,
          vec3(0.265, 0.262, 0.165).mul(n2.mul(0.6).add(0.7)),
          stepBl(n1.mul(0.55).add(n2.mul(0.45)), 0.53, 0.62)
            .mul(stepBl(nz, 0.1, 0.6))
            .mul(dry)
            .mul(0.5),
        ),
      )
      // 물가: 소금기, 젖어 검은 띠, 이끼
      const wet = stepBl(y, 3.4, 1.1).toVar()
      v.assign(
        mix(
          v,
          vec3(0.46, 0.45, 0.42),
          stepBl(y, 2.6, 3.6)
            .mul(stepBl(y, 6.5, 4.2))
            .mul(stepBl(n2, 0.4, 0.7))
            .mul(0.16),
        ),
      )
      v.assign(mix(v, v.mul(vec3(0.24, 0.25, 0.23)), wet.mul(0.88)))
      v.assign(mix(v, vec3(0.018, 0.02, 0.012), stepBl(y, 1.5, 0.2).mul(0.6)))
      v.mulAssign(dark.mul(0.4).oneMinus())
      rough.assign(mix(saturate(float(0.9).sub(n1.mul(0.1))), mix(float(0.16), float(0.42), n2), wet))
      grad.assign(a.grad.mul(0.5 + 0.5 * strat).add(b.grad.mul(0.6)))
      return v
    }
    If(is(CLIFF['tj:rock']), () => {
      c.assign(rock(c, at.raw.w, at.par.x, 1, 1))
      const soil = saturate(at.par.y.mul(1.2)).mul(stepBl(at.raw.w.add(n1.sub(0.5).mul(0.5)), 0.28, 0.62))
      c.assign(mix(c, mix(vec3(0.07, 0.056, 0.038), vec3(0.15, 0.122, 0.086), n2), soil.mul(0.55)))
    })
      .ElseIf(is(CLIFF['tj:stone']), () => {
        c.assign(rock(c, up, float(0), 2.3, 0.45))
      })
      .ElseIf(is(CLIFF['tj:floor']), () => {
        // 솔잎 더미, 낙엽, 흙이 노이즈로 섞이고 비탈에서는 바위가 드러난다
        const q = P.div(s.sizeOf(L.needles))
        const cover = stepBl(at.uv.x.add(n1.sub(0.5).mul(0.9)).add(n2.sub(0.5).mul(0.3)), 0.28, 0.62)
        const needles = s.tint(q, L.needles).mul(vec3(0.075, 0.052, 0.03))
        const leaves = s.tint(P.div(s.sizeOf(L.leafLitter)), L.leafLitter).mul(vec3(0.16, 0.105, 0.06))
        const soil = s.tint(P.div(s.sizeOf(L.forestSoil)), L.forestSoil).mul(vec3(0.1, 0.082, 0.056))
        const ground = mix(mix(soil, leaves, stepBl(n0, 0.42, 0.6)), needles, cover)
          .mul(n1.mul(0.76).add(0.62))
          .mul(n2.mul(0.52).add(0.74))
          .toVar()
        const k = stepBl(at.uv.y.mul(0.72).add(n1.sub(0.5).mul(1.1)).add(n2.sub(0.5).mul(0.5)), 0.56, 0.7).toVar()
        const green = stepBl(n1.mul(0.7).add(n2.mul(0.35)), 0.56, 0.68).mul(k.oneMinus())
        ground.assign(mix(ground, vec3(0.052, 0.064, 0.022).mul(n2.mul(0.8).add(0.6)), green.mul(0.6)))
        const stone = rock(vec3(0.21, 0.183, 0.144), up, float(0), 1, 0.25)
        // 원본은 눈높이만 그려 흙과 솔잎이 누렇다. 하늘에서는 나무 사이의 땅이 도시의 숲 바닥처럼 덤불로 덮여 보여야 산이 이어진다
        const scrub = vec3(0.026, 0.033, 0.013).mul(n1.mul(0.9).add(0.55)).mul(n2.mul(0.6).add(0.7))
        const away = p.sub(cameraPosition).length()
        ground.assign(mix(ground, scrub, max(smoothstep(45, 130, away), smoothstep(10, 60, away).mul(blend.air)).mul(0.75)))
        c.assign(mix(ground, stone, k).mul(0.82))
        rough.assign(mix(float(0.95), rough, k))
        // 숲이 없는 물가의 자갈밭. 바위 그림은 고른 땅에서 1m마다 되풀이되는 무늬가 드러난다
        const shingle = stepBl(at.raw.w.add(n1.sub(0.5).mul(1.6)).add(n2.sub(0.5).mul(0.8)), 0.1, 0.9).toVar()
        const pebble = mix(vec3(0.075, 0.08, 0.05), vec3(0.092, 0.09, 0.084), stepBl(n0.add(at.raw.w.mul(0.5)), 0.7, 1.1)).mul(n2.mul(0.8).add(0.62))
        c.assign(mix(c, mix(pebble, pebble.mul(0.5), stepBl(p.y.add(n1.sub(0.5)), 1.5, 0.5)), shingle))
        rough.assign(mix(rough, float(0.9), shingle))
        k.mulAssign(shingle.oneMinus())
        const g = s.relief(q, float(L.needles)).mul(s.slopeOf(L.needles) * 0.5)
        grad.assign(mix(vec3(g.x, 0, g.y.negate()), grad, k))
      })
      .ElseIf(is(CLIFF['tj:conc']), () => {
        const t = box(s, L.concrete, p, w, 1 / s.sizeOf(L.concrete))
        const run = fbm('z', vec2(f.x.mul(3.2), p.y.mul(0.16)), 1)
          .mul(0.6)
          .add(fbm('w', vec2(f.x.mul(0.9), p.y.mul(0.05)), 4).mul(0.4))
        const side = stepBl(up, 0.7, 0.4)
        c.mulAssign(vec3(1.1, 1, 0.86).mul(t.shade.mul(0.85).add(0.15)).mul(n1.mul(0.4).add(0.78)))
        c.assign(mix(c, c.mul(vec3(0.4, 0.39, 0.36)), stepBl(run, 0.5, 0.64).mul(0.62).mul(at.raw.w).mul(side)))
        const px = max(dFdx(p.y).abs(), dFdy(p.y).abs())
        c.mulAssign(
          line(abs(p.y.div(0.9).fract().sub(0.5)).oneMinus().sub(0.5).mul(0.9), float(0.012), px)
            .mul(side)
            .mul(0.35)
            .oneMinus(),
        )
        c.assign(
          mix(
            c,
            vec3(0.085, 0.092, 0.055),
            stepBl(n1.mul(0.6).add(n2.mul(0.4)), 0.56, 0.66)
              .mul(side.oneMinus())
              .mul(0.5),
          ),
        )
        grad.assign(t.grad.mul(0.5))
      })
      .ElseIf(is(CLIFF['tj:block']), () => {
        // 45x30cm로 다듬은 밝은 돌. 벽이 굽어 있어 가로 자리는 벽을 따라 잰 값으로 어림한다
        const h = 0.3
        const row = floor(p.y.div(h)).toVar()
        const u = P.x.mul(0.85).add(P.y.mul(0.55)).div(0.46).add(row.mod(2).mul(0.5)).toVar()
        const k = floor(u).toVar()
        const e = min(
          abs(fract(u).sub(0.5)).oneMinus().sub(0.5).mul(0.46),
          abs(fract(p.y.div(h)).sub(0.5))
            .oneMinus()
            .sub(0.5)
            .mul(h),
        )
        const rv = hash3(uvec3(uint(k.add(65536)), uint(row.add(65536)), uint(3))).x
        const px = max(dFdx(p).length(), dFdy(p).length())
        const t = box(s, L.rockB, p, w, 0.9)
        const side = stepBl(up, 0.7, 0.4)
        c.assign(vec3(0.4, 0.375, 0.325).mul(rv.mul(0.45).add(0.7)).mul(n1.mul(0.5).add(0.72)).mul(t.shade.mul(0.5).add(0.5)))
        c.assign(mix(c, vec3(0.085, 0.078, 0.066), line(e, float(0.022), px).mul(side)))
        c.mulAssign(
          stepBl(fbm('z', vec2(P.x.add(P.y).mul(2.5), p.y.mul(0.2)), 1), 0.5, 0.66)
            .mul(0.4)
            .mul(side)
            .oneMinus(),
        )
        grad.assign(t.grad.mul(0.5))
      })
      .ElseIf(is(CLIFF['tj:white']), () => {
        // 바닷바람에 낡은 흰 칠. 판 이음 밑으로 옅은 때와 녹물이 흐르고 밑동은 젖어 누렇다
        const u = P.x.add(P.y.mul(0.35)).toVar()
        const side = stepBl(up, 0.6, 0.3).toVar()
        const run = fbm('z', vec2(u.mul(2.6), p.y.mul(0.12)), 1).toVar()
        const rust = fbm('z', vec2(u.mul(9), p.y.mul(0.3)), 1)
        c.mulAssign(n0.mul(0.14).add(0.88).mul(n1.mul(0.12).add(0.93)))
        c.assign(mix(c, c.mul(vec3(0.7, 0.68, 0.62)), stepBl(run, 0.5, 0.68).mul(0.34).mul(side)))
        c.assign(
          mix(
            c,
            vec3(0.36, 0.27, 0.18),
            stepBl(rust, 0.6, 0.72)
              .mul(stepBl(n1, 0.52, 0.7))
              .mul(0.22)
              .mul(side),
          ),
        )
        c.assign(
          mix(
            c,
            vec3(0.3, 0.29, 0.24),
            stepBl(p.y, 45, 41.5)
              .mul(stepBl(n1, 0.35, 0.65))
              .mul(0.28),
          ),
        )
        rough.assign(n1.mul(0.22).add(0.5))
      })
      .Else(() => {
        // 우레탄 방수 도막: 1.05m마다 덧댄 이음
        const i = P.y.div(1.05)
        const strip = hash3(uvec3(uint(floor(i).add(65536)), uint(3), uint(5))).x
        c.mulAssign(n0.mul(0.44).add(0.76).mul(n1.mul(0.38).add(0.8)).mul(strip.mul(0.2).add(0.9)))
        c.assign(mix(c, vec3(0.06, 0.098, 0.062), stepBl(n0, 0.53, 0.6).mul(0.3)))
        c.assign(mix(c, vec3(0.04, 0.052, 0.034), stepBl(n1.mul(0.55).add(n2.mul(0.45)), 0.55, 0.68).mul(0.45)))
      })
    // 비탈 밑의 땅과 옹벽은 원본보다 3할쯤 어둡게 읽힌다. 둘레 바위에서 되비치는 빛이 하늘빛 부피에 적게 잡힌 몫을 색으로 되돌린다
    c.mulAssign(select(is(CLIFF['tj:white']), float(1.12), select(is(CLIFF['tj:floor']), float(1.4), float(1.27))))
    return c
  })().toVar('zCliffColor')
  m.colorNode = color
  // 정밀 바위의 틈을 메우려고 껍질에 바짝 붙인 땅은 랜드마크 절벽의 겉면을 뚫고 나온다. 절벽이 바뀌는 거리에서 내려놓는다
  const away = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.sub(cameraPosition).length()
  const sunk = attribute('par', 'vec4')
    .x.mul(select(at.kind.equal(uint(CLIFF['tj:floor'])), float(1), float(0)))
    .mul(smoothstep(blend.to.sub(5), blend.to.add(20), away))
  m.positionNode = movedPosition(positionGeometry.sub(vec3(0, sunk.mul(SINK).mul(perMeter()), 0)))
  m.roughnessNode = rough
  m.specularColorNode = vec3(0.64)
  const g = grad.sub(n.mul(grad.dot(n)))
  m.normalNode = cameraViewMatrix.mul(vec4(n.sub(g).normalize(), 0)).xyz.normalize()
  light.apply(m, color)
  return m
}
