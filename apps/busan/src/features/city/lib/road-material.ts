import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { TownShadeNode } from '../../../shared/tsl/town-shade'
import { hash3, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  abs,
  attribute,
  dFdx,
  dFdy,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  saturate,
  select,
  smoothstep,
  uint,
  uvec3,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { movedPosition } from '../../../shared/tsl/motion'
import { SHINE, dryNight, reflective, shineAtNight } from '../../../shared/tsl/reflective'
import { cityUv, maps } from '../../../shared/tsl/world'
import { applyCityLight } from './facade-material'
import { property } from './nodes'
import { bedrock, noise, yes } from './surface-common'
import { SURF, headingVector, line, scattered, surface, surfaceMix, surfaceSwitch, tiltedNormal } from './surface-detail'
import { SPAN } from './tile-geometry'

/** 정수 칸 둘과 씨앗 -> 난수 셋. 칸 번호가 음수여도 되게 밀어 둔다. */
const cellHash = (x: N, y: N, seed: number): N => hash3(uvec3(uint(x.add(32768)), uint(y.add(32768)), uint(seed)))
/** span(m)마다 놓인 줄까지의 거리(m). */
const toJoint = (v: N, span: number | N): N => abs(fract(v.div(span).add(0.5)).sub(0.5)).mul(span)

/**
 * 도로. 정점의 w(16비트)에 종류 4비트, 낡음 7비트, 길의 방위 5비트가 들어 있다(scripts/web/export_tiles.py).
 * 종류: 0 차도, 1 골목, 2 보도, 3 연석, 4 콘크리트, 5 흰 선, 6 노란 선, 7 철, 8 틈, 9 녹, 10 해안 절벽, 11 물받이, 12 과속방지턱, 13 석축, 14 난간.
 * 낡음 자리는 종류마다 뜻이 다르다: 차도는 길마다의 밝기, 골목은 노면의 갈래(40으로 나눈 몫)와 난수, 보도는 블록의 갈래와 난수, 선과 콘크리트는 낡음.
 * 무늬는 길 방향을 따라 놓인다. 옛 타일은 방위가 0이라 동서로 놓인다.
 */
export const createRoadMaterial = () => {
  const m = new MeshPhysicalNodeMaterial()
  m.envNode = new TownShadeNode('road') as never
  m.name = 'road'
  m.userData.switches = { dryNight }
  const raw = attribute('surface', 'vec4').w.mul(65535).round()
  const w = varying(raw).setInterpolation('flat')
  const dir = varying(headingVector(floor(raw.div(2048)))).setInterpolation('flat')
  const rough = property('float', 'roadRough')
  const spec = property('float', 'roadSpec')
  const metal = property('float', 'roadMetal')
  const slope = property('vec2', 'roadSlope')
  /** 밤에 거리를 비추는 [양, 거칠기](reflective.ts의 SHINE) */
  const shine = property('vec2', 'roadShine')
  const on = surfaceSwitch.pattern
  const grain = surfaceSwitch.grain

  const color = Fn(() => {
    const kind = floor(w.mod(16)).toVar()
    const code = floor(w.div(16)).mod(128).toVar()
    const age = code.div(127)
    const is = (k: number) => abs(kind.sub(k)).lessThan(0.5)
    const P = positionWorld
    const p = P.xz
    // 타일 안의 m 좌표. 세계 좌표는 원점에서 9km 떨어지면 1mm 단위라 가는 줄눈의 화소 크기 계산이 거칠어진다
    const lm = positionLocal.xz.mul(SPAN).toVar()
    const gx = dFdx(lm).toVar()
    const gy = dFdy(lm).toVar()
    const px = max(gx.length(), gy.length()).toVar()
    // 비스듬히 보면 화소가 깊이 쪽으로만 길다. 긴 쪽으로 재면 몇 m 앞에서부터 요철이 사라져 두 축의 기하평균을 쓴다
    const fine = smoothstep(0.012, 0.12, gx.length().mul(gy.length()).sqrt()).oneMinus().toVar()
    // 길 좌표: (길 방향, 가로)
    const q = vec2(lm.x.mul(dir.x).add(lm.y.mul(dir.y)), lm.y.mul(dir.x).sub(lm.x.mul(dir.y))).toVar()
    const up = smoothstep(0.5, 0.8, normalWorldGeometry.y).toVar()
    // 세운 면은 (길 방향, 높이)로 펼쳐 읽는다
    const flatUv = mix(vec2(q.x, P.y), lm, up).toVar()
    const fx = dFdx(flatUv).toVar()
    const fy = dFdy(flatUv).toVar()
    const n0 = noise('x', p, 0.045).toVar()
    const n1 = noise('y', p, 0.3).toVar()
    const n2 = noise('z', p, 3.5).toVar()
    const c = vec3(0).toVar()
    rough.assign(0.9)
    spec.assign(0.45)
    metal.assign(0)
    slope.assign(vec2(0))
    shine.assign(vec2(...SHINE.asphalt))
    // 선이 벗겨진 자리에 비치는 아스팔트
    const under = vec3(0.05, 0.05, 0.052).mul(n1.mul(0.3).add(0.85))

    If(kind.lessThan(1.5).or(is(11)), () => {
      const alley = yes(is(1)).toVar()
      const variant = floor(code.div(40)).mul(alley).toVar()
      const rnd = mix(age, code.mod(40).div(39), alley).toVar()
      If(is(11).or(variant.greaterThan(1.5)), () => {
        // 콘크리트 골목과 물받이
        const gutter = yes(is(11))
        const span = mix(float(4), float(1.5), gutter)
        // 타설 칸마다 그림을 밀어 읽는다. 그림의 큰 금이 칸을 넘어 한 줄로 이어지면 되풀이가 드러난다
        const slab = cellHash(floor(q.x.div(span).add(0.5)), float(3), 17)
        // 거북등처럼 갈라진 자리는 군데군데다. 골목 전체가 갈라지면 되풀이가 먼저 보인다
        const broken = yes(n0.mul(0.55).add(n1.mul(0.43)).add(n2.mul(0.02)).add(slab.z.sub(0.5).mul(0.16)).greaterThan(0.53)).mul(on)
        const t = surfaceMix(lm.add(slab.xy.mul(2.23)), SURF.concrete, SURF.cracked, broken, gx, gy)
        const joint = line(toJoint(q.x, span), 0.025, px).mul(on)
        const stain = stepBl(n0.mul(0.6).add(n1.mul(0.5)), 0.52, 0.76)
        c.assign(
          mix(vec3(0.2, 0.192, 0.176), vec3(0.215, 0.21, 0.198), gutter)
            .mul(rnd.mul(0.24).add(0.88))
            .mul(mix(float(1), t.shade, grain))
            .mul(n1.mul(0.36).add(0.82))
            .mul(joint.mul(0.55).oneMinus())
            .mul(stain.mul(0.3).oneMinus()),
        )
        spec.assign(0.5)
        slope.assign(t.slope.mul(0.7).mul(fine))
      }).Else(() => {
        // 땜질한 골목이라도 금은 군데군데만 간다. 길 전체에 깔면 넓은 자리가 온통 같은 금이다
        const cracked = yes(variant.greaterThan(0.5))
          .mul(yes(n0.mul(0.6).add(n1.mul(0.38)).add(n2.mul(0.02)).greaterThan(0.53)))
          .mul(on)
        const t = surfaceMix(scattered(lm, noise('x', p, 0.09), n2), SURF.asphalt, SURF.asphaltOld, cracked, gx, gy)
        // 큰길은 여러 중심선이 한 면을 나눠 가져, 길마다의 밝기 차가 크면 삼각형 조각으로 드러난다. 큰길에서는 넓은 노이즈가 밝기를 정하고 길마다의 차는 작게 둔다
        const tone = saturate(
          rnd
            .mul(mix(float(0.2), float(0.7), alley))
            .add(n0.mul(0.5))
            .add(mix(float(0.15), float(-0.1), alley)),
        )
        // 큰길은 짙고 새 포장일수록 검다. 골목은 바래서 회색이다
        const fresh = mix(vec3(0.045, 0.046, 0.05), vec3(0.09, 0.089, 0.087), tone)
        const faded = mix(vec3(0.062, 0.062, 0.062), vec3(0.104, 0.101, 0.096), tone).mul(mix(float(1), float(0.86), yes(variant.greaterThan(0.5))))
        // 길 방향으로 늘어진 바퀴 자국과 물길
        const streak = maps.noise.sample(vec2(q.x.mul(0.006), q.y.mul(0.16))).y
        // 덧씌운 자리: 길 방향으로 긴 네모. 칸(14 x 1.7m)마다 하나까지
        const cell = vec2(q.x.div(14), q.y.div(1.7))
        const f = fract(cell)
        const r = cellHash(floor(cell.x), floor(cell.y), 11)
        const from = r.y.mul(0.35)
        const inside = min(min(f.x.sub(from), from.add(0.3).add(r.z.mul(0.35)).sub(f.x)).mul(14), min(f.y.sub(0.08), float(0.92).sub(f.y)).mul(1.7)).toVar()
        const has = yes(r.x.lessThan(mix(float(0.1), mix(float(0.16), float(0.52), yes(variant.greaterThan(0.5))), alley))).mul(on)
        const patch = saturate(inside.div(px).add(0.5)).mul(has)
        const seal = line(abs(inside), 0.035, px).mul(has)
        // 길을 가로질러 판 자리(23m 칸마다 하나까지, 폭 0.9m)
        const tx = q.x.div(23)
        const dig = toJoint(q.x.add(11.5), 23)
        const trench = saturate(float(0.45).sub(dig).div(px).add(0.5))
          .mul(yes(cellHash(floor(tx), float(7), 3).x.lessThan(mix(float(0.12), float(0.3), alley))))
          .mul(on)
        const base = mix(fresh, faded, alley)
          .mul(mix(float(1), t.shade.pow(1.3), grain))
          .mul(streak.mul(0.22).add(0.89))
          .mul(n1.mul(0.3).add(0.85))
        c.assign(
          base
            .mul(mix(float(1), mix(float(0.62), float(1.25), yes(r.z.greaterThan(0.72))), patch))
            .mul(seal.mul(0.55).oneMinus())
            .mul(trench.mul(0.26).oneMinus()),
        )
        rough.assign(float(0.93).sub(patch.mul(0.05)))
        // 차바퀴에 닳은 자국은 반들거린다
        shine.assign(mix(vec2(...SHINE.asphalt), vec2(...SHINE.track), stepBl(streak, 0.5, 0.72)))
        spec.assign(0.42)
        slope.assign(t.slope.mul(fine).mul(patch.mul(0.4).oneMinus()))
      })
    })
      .ElseIf(is(2), () => {
        // 보도블록: 0 I형(0.2 x 0.1, 엇갈림), 1 네모(0.3), 2 판석(0.6 x 0.4, 엇갈림)
        const type = floor(code.div(40)).toVar()
        const rnd = code.mod(40).div(39)
        const bw = select(type.lessThan(0.5), float(0.2), select(type.lessThan(1.5), float(0.3), float(0.6))).toVar()
        const bh = select(type.lessThan(0.5), float(0.1), select(type.lessThan(1.5), float(0.3), float(0.4))).toVar()
        const row = floor(q.y.div(bh)).toVar()
        const u = q.x
          .div(bw)
          .add(
            row
              .mod(2)
              .mul(0.5)
              .mul(yes(abs(type.sub(1)).greaterThan(0.5))),
          )
          .toVar()
        const col = floor(u).toVar()
        const bx = u.sub(col).mul(bw)
        const by = q.y.div(bh).sub(row).mul(bh)
        const e = min(min(bx, bw.sub(bx)), min(by, bh.sub(by)))
        const r = cellHash(col, row, 3).toVar()
        // 블록이 화소보다 작아지면 섞인 비율로 넘어간다
        const far = max(smoothstep(bw.mul(0.16), bw.mul(0.7), gx.length().mul(gy.length()).sqrt()), on.oneMinus()).toVar()
        const pair = floor(rnd.mul(2.99))
        const slab = yes(type.greaterThan(1.5))
        const a = mix(
          select(pair.lessThan(0.5), vec3(0.245, 0.15, 0.112), select(pair.lessThan(1.5), vec3(0.3, 0.235, 0.15), vec3(0.27, 0.265, 0.25))),
          vec3(0.33, 0.325, 0.31),
          slab,
        )
        const b = mix(select(pair.lessThan(1.5), vec3(0.3, 0.29, 0.265), vec3(0.14, 0.14, 0.145)), vec3(0.25, 0.245, 0.235), slab)
        // 길을 가로지르는 띠(6m마다 0.6m)와 넓은 구역으로 두 색을 가른다
        const band = yes(toJoint(q.x, 6).lessThan(0.3)).mul(slab.oneMinus())
        const zone = max(band, stepBl(noise('x', p, 0.011).add(rnd.sub(0.5).mul(0.3)), 0.46, 0.52))
        const odd = mix(yes(r.y.greaterThan(0.86)), float(0.14), far)
        const t = surface(lm, SURF.concrete, gx, gy)
        const joint = line(e, mix(float(0.008), float(0.012), slab), px).mul(far.oneMinus())
        c.assign(
          mix(mix(a, b, zone), mix(b, a, zone), odd)
            .mul(mix(r.x.mul(0.34).add(0.83), float(1), far))
            .mul(mix(float(1), t.shade.mul(0.6).add(0.4), grain))
            .mul(n1.mul(0.3).add(0.85))
            .mul(joint.mul(0.72).oneMinus())
            .mul(
              stepBl(n0.mul(0.5).add(n2.mul(0.5)), 0.56, 0.72)
                .mul(0.2)
                .oneMinus(),
            ),
        )
        rough.assign(float(0.86).sub(n1.mul(0.08)))
        shine.assign(mix(vec2(...SHINE.block), vec2(...SHINE.slab), slab))
        spec.assign(0.5)
        // 블록마다 조금 다른 기울기
        slope.assign(r.xz.sub(0.5).mul(0.09).mul(far.oneMinus()).add(t.slope.mul(0.5)).mul(fine).mul(surfaceSwitch.relief))
      })
      .ElseIf(is(3), () => {
        // 화강석 연석: 1m 돌의 이음
        const t = surface(flatUv, SURF.granite, fx, fy)
        const joint = line(toJoint(q.x, 1), 0.012, px).mul(on)
        c.assign(
          vec3(0.34, 0.335, 0.32)
            .mul(mix(float(1), t.shade, grain))
            .mul(n1.mul(0.4).add(0.8))
            .mul(joint.mul(0.6).oneMinus())
            .mul(mix(float(0.8), float(1), up)),
        )
        rough.assign(0.8)
        slope.assign(t.slope.mul(0.5).mul(fine))
      })
      .ElseIf(is(4), () => {
        const t = surface(flatUv, SURF.concrete, fx, fy)
        const side = vec2(P.x.add(P.z), P.y.mul(0.12))
        const conc = vec3(0.33, 0.32, 0.295)
          .mul(mix(float(1), t.shade.mul(0.7).add(0.3), grain))
          .mul(n1.mul(0.5).add(0.72))
          .toVar()
        conc.assign(
          mix(
            conc,
            conc.mul(0.45),
            stepBl(noise('z', side, 1.3), 0.5, 0.75)
              .mul(age)
              .mul(0.6),
          ),
        )
        // 물때: 바다에 닿은 안벽에만. 모래밭 뒤의 낮은 옹벽까지 검어지지 않게 둘레 지형이 거의 0m인 곳으로 좁힌다
        c.assign(
          mix(
            conc,
            vec3(0.045, 0.046, 0.036),
            stepBl(P.y, 1.6, 0.2)
              .mul(stepBl(maps.terrain.sample(cityUv(P)).r, 1.3, 0.5))
              .mul(0.8),
          ),
        )
        rough.assign(0.86)
        slope.assign(t.slope.mul(0.6).mul(fine))
      })
      .ElseIf(kind.lessThan(6.5), () => {
        // 흰 선과 노란 선. 얼룩으로 벗겨지고, 골재의 솟은 자리부터 닳는다
        const t = surface(lm, SURF.asphalt, gx, gy)
        const worn = stepBl(n2.add(n1.sub(0.5).mul(0.7)), 0.56, 0.78).mul(age.mul(0.6).add(0.1))
        const chip = stepBl(t.shade.add(n2.mul(0.3)), 1.08, 1.4)
          .mul(age.mul(0.7).add(0.3))
          .mul(on)
        const paint = mix(vec3(0.56, 0.56, 0.54), vec3(0.56, 0.33, 0.05), yes(kind.greaterThan(5.5))).mul(n1.mul(0.24).add(0.86))
        c.assign(mix(paint, under.mul(t.shade), saturate(worn.add(chip))))
        rough.assign(0.8)
        slope.assign(t.slope.mul(0.6).mul(fine))
      })
      .ElseIf(is(12), () => {
        // 과속방지턱: 노랑과 흰색의 빗금(폭 0.45m)
        const stripe = yes(fract(q.x.add(q.y).div(0.9)).lessThan(0.5))
        const worn = stepBl(n2.add(n1.sub(0.5).mul(0.7)), 0.5, 0.7).mul(0.6)
        c.assign(mix(mix(vec3(0.56, 0.36, 0.05), vec3(0.56, 0.56, 0.54), stripe), under, worn))
        rough.assign(0.8)
      })
      .ElseIf(is(13), () => {
        // 석축: 막돌을 엇갈려 쌓은 벽(0.5 x 0.32m). 줄눈이 깊어 어둡다
        const row = floor(P.y.div(0.32)).toVar()
        const u = q.x
          .div(0.5)
          .add(row.mod(2).mul(0.5))
          .add(cellHash(row, float(1), 9).x.mul(0.3))
          .toVar()
        const col = floor(u)
        const e = min(min(u.sub(col), col.add(1).sub(u)).mul(0.5), min(P.y.sub(row.mul(0.32)), row.add(1).mul(0.32).sub(P.y)))
        const r = cellHash(col, row, 5)
        const t = surface(flatUv, SURF.rock, fx, fy)
        const joint = line(e, 0.035, px).mul(on)
        const moss = stepBl(noise('z', vec2(q.x, P.y.mul(0.4)), 0.7).add(n0.mul(0.4)), 0.62, 0.8)
        c.assign(
          mix(vec3(0.2, 0.185, 0.16), vec3(0.3, 0.285, 0.255), r.x)
            .mul(mix(float(1), t.shade, grain))
            .mul(joint.mul(0.62).oneMinus())
            .mul(mix(vec3(1), vec3(0.55, 0.62, 0.42), moss.mul(0.32)))
            .mul(mix(float(1), float(0.9), up)),
        )
        rough.assign(0.92)
      })
      .ElseIf(is(14), () => {
        // 난간: 아연 도금한 강관
        c.assign(vec3(0.42, 0.43, 0.43).mul(n1.mul(0.2).add(0.9)))
        rough.assign(0.48)
        metal.assign(0.6)
        spec.assign(1)
      })
      .ElseIf(is(10), () => {
        // 수직에 가까운 면이라 가로 좌표만 쓰는 무늬는 세로줄이 된다. 높이를 섞어 읽는다
        const face = P.xz.add(P.y.mul(0.8))
        c.assign(bedrock(P, noise('y', face, 0.33), noise('z', face, 2.4)))
        rough.assign(0.82)
        spec.assign(1)
      })
      .Else(() => {
        // 7 철, 8 틈, 9 녹
        const steel = yes(is(7).or(is(9)))
        c.assign(select(is(7), vec3(0.32, 0.33, 0.33), select(is(8), vec3(0.004), vec3(0.18, 0.12, 0.09))))
        rough.assign(mix(float(0.82), float(0.42), steel))
        metal.assign(steel.mul(0.7))
        spec.assign(1)
      })
    return c
  })().toVar('roadColor')

  // 겹친 면의 깜박임을 막으려고 노면 표시를 카메라 쪽으로 조금 띄운다
  const mark = raw.mod(16)
  const isMark = select(
    mark
      .greaterThan(4.5)
      .and(mark.lessThan(6.5))
      .or(mark.greaterThan(11.5).and(mark.lessThan(12.5))),
    float(1),
    float(0),
  )
  m.positionNode = movedPosition(positionLocal.add(vec3(0, isMark.mul(0.025 / SPAN), 0)))
  m.colorNode = color
  m.roughnessNode = rough
  m.metalnessNode = metal
  m.specularColorNode = vec3(spec)
  const [amount, blur] = shineAtNight(shine.x, shine.y)
  m.mrtNode = reflective(amount.mul(smoothstep(0.9, 0.98, normalWorldGeometry.y)), blur)
  m.normalNode = tiltedNormal(normalWorldGeometry, slope.mul(smoothstep(0.5, 0.8, normalWorldGeometry.y)))
  applyCityLight(m, color, undefined, true)
  return m
}
