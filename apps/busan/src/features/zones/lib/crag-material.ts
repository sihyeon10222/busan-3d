import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { lum, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  abs,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  dFdx,
  dFdy,
  float,
  max,
  mix,
  positionWorld,
  saturate,
  select,
  smoothstep,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { isNearRock } from './cliff-blend'
import { fbm } from './fbm'
import { normalWorldGeometry, property, vec4 } from './nodes'
import { LAYER as L, type Surfaces } from './surfaces'
import type { ZoneLight } from './zone-light'

/**
 * 태종대의 바위와 막돌 쌓기(scripts/web/zone_tj_rock.py의 형상). lib_tj_mats.py의 rock·stone.
 * 형상에 법선을 주지 않고 삼각형마다 제 법선으로 그려 쪼개진 모서리를 살린다. 그림도 삼각형이 가장 많이 향한 쪽 하나에서만 비춘다.
 * 세 방향을 섞지 않아 싸고, 이음매는 어차피 모서리라 보이지 않는다.
 * fades: 멀리서 랜드마크 절벽으로 넘어가는 칸에 쓰는 것(cliff-blend.ts). 화소를 버리는 재질은 깊이 검사가 늦어 나머지 칸에는 쓰지 않는다.
 * col 색과 구석의 그늘(a), normal 둘레와 섞은 법선과 풀 자리(w), position.w 0 바위 1 막돌
 */
export const createCragMaterial = (s: Surfaces, light: ZoneLight, fades = false) => {
  const m = new MeshPhysicalNodeMaterial({ flatShading: true })
  m.name = fades ? 'zone-crag-far' : 'zone-crag'
  if (fades) m.maskNode = isNearRock()
  const raw = varying(attribute('col', 'vec4'))
  const base = raw.rgb.mul(raw.rgb)
  const extra = varying(attribute('extra', 'vec4'))
  const stone = varying(attribute('surface', 'vec4').w.mul(65535)).toVar('cragStone')
  const rough = property('float', 'zCragRough')
  const grad = property('vec3', 'zCragGrad')
  const flat = normalWorldGeometry
  const color = Fn(() => {
    const p = positionWorld.toVar()
    const px = dFdx(p).toVar()
    const py = dFdy(p).toVar()
    const dist = p.sub(cameraPosition).length().toVar()
    const a = abs(flat).toVar()
    const top = a.y.greaterThan(max(a.x, a.z).mul(0.9)).toVar()
    const east = a.x.greaterThan(a.z).toVar()
    /** 삼각형이 향한 쪽의 평면 좌표 */
    const face = (q: N): N => select(top, q.xz, select(east, q.zy, q.xy))
    const q = face(p).toVar()
    const gx = face(px).toVar()
    const gy = face(py).toVar()
    const read = (layer: number, scale: number) => {
      const [u, dx, dy] = [q.mul(scale), gx.mul(scale), gy.mul(scale)]
      return { c: s.shade(u, layer, dx, dy), g: s.relief(u, float(layer), dx, dy).mul(s.slopeOf(layer)).toVar() }
    }
    const strat = mix(float(1), float(0.45), stone)
    const up = saturate(extra.y).toVar()
    // 얼룩은 비탈에서도 늘어나지 않게 옆면은 높이로 읽는다
    const f = mix(vec2(p.x.sub(p.z), p.y), vec2(p.x, p.z.negate()), smoothstep(0.4, 0.7, up)).toVar()
    const n0 = fbm('x', f, 0.3).toVar()
    const n1 = fbm('y', f, 1.9).toVar()
    const n2 = fbm('z', f, 11).toVar()
    const A = read(L.rockA, 0.36)
    const B = read(L.rockB, 0.52)
    const S = read(L.seaRock, 0.9)
    const lid = stepBl(up.add(n1.sub(0.5).mul(0.3)), 0.62, 0.9).toVar()
    const det = mix(mix(A.c, B.c, stepBl(n0, 0.42, 0.58)), mix(S.c, A.c, 0.45), lid).clamp(0.22, 2.1)
    const v = base.mul(det.mul(0.82).add(0.22)).mul(n0.mul(0.36).add(0.84)).mul(n2.mul(0.3).add(0.86)).toVar()
    // 층리: 높이를 따라 누렇게 산화한 켜와 잿빛 켜
    const bed = fbm('z', vec2(p.x.mul(0.2).sub(p.z.mul(0.1)), p.y.mul(1.5).add(p.x.mul(0.4))), 1).toVar()
    const high = stepBl(p.y, 5, 12)
    v.assign(mix(v, lum(v).mul(vec3(1.52, 1.02, 0.6)), stepBl(bed, 0.5, 0.62).mul(0.72).mul(strat).mul(high)))
    v.assign(mix(v, lum(v).mul(vec3(1.16, 1.02, 0.82)), stepBl(bed, 0.45, 0.34).mul(0.38).mul(strat)))
    v.assign(mix(v, v.mul(vec3(1.5, 0.92, 0.5)), stepBl(fbm('y', vec2(f.x, f.y.mul(0.3)), 0.8), 0.56, 0.72).mul(0.72)))
    // 지의류와 새 배설물
    const y = p.y.add(n0.sub(0.5).mul(2.4)).add(n1.sub(0.5).mul(1.1)).toVar()
    v.assign(
      mix(
        v,
        vec3(0.265, 0.262, 0.165).mul(n2.mul(0.6).add(0.7)),
        stepBl(n1.mul(0.55).add(n2.mul(0.45)), 0.53, 0.62)
          .mul(stepBl(up, 0.1, 0.6))
          .mul(stepBl(y, 6, 11))
          .mul(0.5),
      ),
    )
    const drop = stepBl(fbm('y', vec2(f.x.mul(1.5), p.y.mul(0.32)), 1), 0.61, 0.68)
      .mul(stepBl(n0, 0.46, 0.6))
      .mul(stepBl(y, 9, 14))
    v.assign(mix(v, vec3(0.6, 0.59, 0.55), drop.mul(lid.mul(0.65).add(0.35)).mul(0.6).mul(stone.oneMinus())))
    // 턱에 쌓인 흙. 풀은 여기에 심는다(zones/taejongdae.py)
    const soil = saturate(extra.w.mul(1.2)).mul(stepBl(up.add(n1.sub(0.5).mul(0.5)), 0.28, 0.62))
    v.assign(mix(v, mix(vec3(0.07, 0.056, 0.038), vec3(0.15, 0.122, 0.086), n2), soil.mul(0.55)))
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
    v.mulAssign(
      stepBl(p.y, 9, 3)
        .mul(stepBl(n1, 0.52, 0.64))
        .mul(0.3)
        .oneMinus(),
    )
    // 멀어질수록 형상이 성겨지므로, 쪼개진 덩어리의 명암과 기울기를 칸 무늬로 대신한다. 가까이에서는 진짜 형상이 맡는다
    const coarse = smoothstep(9, 38, dist).toVar()
    const cell = (size: number) =>
      maps.voro
        .sample(
          q
            .add(bed.mul(0.6))
            .div(vec2(size * 1.5, size))
            .div(24),
        )
        .toVar()
    const big = cell(0.62)
    const small = cell(0.2)
    const joint = smoothstep(0.01, 0.1, big.w)
      .mul(0.55)
      .add(0.45)
      .mul(smoothstep(0.01, 0.16, small.w).mul(0.35).add(0.65))
    v.mulAssign(mix(float(1), big.x.mul(0.5).add(0.86).mul(small.x.mul(0.7).add(0.78)).mul(joint), coarse))
    // 손가락 두께에서 한 뼘까지의 얇은 켜. 옆면에만 보이고 켜의 밑은 그늘져 검다
    const thin = maps.noise.sample(vec2(p.x.mul(0.8).add(p.z.mul(0.6)).mul(0.34), p.y.add(p.x.mul(0.16)).add(n0.sub(0.5).mul(3)).mul(5.2)).div(8)).z.toVar()
    const side = stepBl(up, 0.82, 0.5).mul(strat).toVar()
    v.mulAssign(mix(float(1), smoothstep(0.24, 0.52, thin).mul(0.52).add(0.6), side))
    v.mulAssign(1.2)
    rough.assign(mix(saturate(float(0.9).sub(n1.mul(0.1))), mix(float(0.16), float(0.42), n2), wet))
    // 결의 기울기를 세계 좌표로. 멀어지면 화소보다 잘아 반짝이므로 눕힌다
    const g = mix(mix(A.g, B.g, stepBl(n0, 0.42, 0.58)), S.g.mul(0.8), lid)
      .add(S.g.mul(0.35))
      .mul(strat.mul(0.45).add(0.4))
      .mul(smoothstep(20, 90, dist).mul(0.6).oneMinus())
      .toVar()
    const lean = big.xy.sub(0.5).mul(0.9).add(small.yx.sub(0.5).mul(1)).mul(coarse).mul(strat)
    g.addAssign(lean)
    g.y.addAssign(thin.sub(0.5).mul(1.5).mul(side))
    grad.assign(select(top, vec3(g.x, 0, g.y), select(east, vec3(0, g.y, g.x), vec3(g.x, g.y, 0))))
    return v
  })().toVar('zCragColor')
  m.colorNode = color
  m.roughnessNode = rough
  m.specularColorNode = vec3(0.64)
  // 삼각형의 법선에 둘레의 법선을 조금 섞는다. 줄이면서 생긴 삼각형의 모서리까지 칼로 자른 듯 보이지 않게 하는 몫이다
  const n = mix(flat, extra.xyz.normalize(), 0.18).normalize()
  const t = grad.sub(n.mul(grad.dot(n)))
  m.normalNode = cameraViewMatrix.mul(vec4(n.sub(t).normalize(), 0)).xyz.normalize()
  // 구석의 그늘(방향 112개로 잰 값). 틈 속이 검어야 쪼개진 바위로 보인다
  m.aoNode = raw.a.mul(0.95).add(0.09).min(1)
  light.apply(m, color)
  return m
}
