import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import { TownShadeNode } from '../../../shared/tsl/town-shade'
import { bump, hash3, lum, stepBl } from '../../../shared/tsl/math'
import {
  abs,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  floor,
  log2,
  max,
  mix,
  normalView,
  normalWorld,
  positionView,
  positionWorld,
  saturate,
  smoothstep,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { sparkOf, sunFlash, townFlash } from '../../../shared/tsl/town-panes'
import { paintWall } from '../../../shared/tsl/town-tint'
import { signGlow, world } from '../../../shared/tsl/world'
import { applyCityLight, wallAttributes } from './facade-material'
import { stripes } from './facade-pattern'
import { noise, yes } from './surface-common'

/** 지붕의 무늬(덧칠·물 고인 자국·설비 그림자·골과 줄눈·요철)를 끄는 스위치. 0이면 지붕색에 얼룩만 남는다 */
export const roofDetail = uniform(1)
/**
 * 옥상 얼룩의 경계를 풀어 주는 정도(0 = 4차 전의 또렷한 얼룩). 좁은 문턱으로 자른 덧칠과 물자국은 하늘에서 군복 무늬로 읽혔다(air 30).
 * 사진의 옥상은 방수색이 거의 고르고 때가 넓게 번진다
 */
export const roofCalm = uniform(1)

/** 실제 옥상 부품(물탱크, 실외기)이 그려지는 거리(m). 그 밖에서는 지붕 무늬가 설비의 그림자를 대신한다(features/props의 거리와 타일 a 단계 950m) */
const PROPS = { from: 450, to: 900 } as const

/** 지붕 면의 반사율이 넘지 못하게 누르는 자리. 볕 든 지붕의 화면 값이 벽보다 조금 어둡다 */
const ROOF_WHITE = 0.24

/**
 * 지붕(재질 1)과 테두리·옥탑(재질 4).
 * 방수 페인트 옥상은 한 장의 밝은 색이 아니다: 바래고, 군데군데 덧칠하고, 물이 고였던 자리가 남고, 설비가 놓여 있다.
 * 무늬는 화소가 덮는 몫으로 그려 거리 제한 없이 평균으로 넘어간다.
 */
export const createRoofMaterial = () => {
  const m = new MeshPhysicalNodeMaterial()
  m.envNode = new TownShadeNode('wall') as never
  m.name = 'roof'
  // 처음 값은 기기 단계가 정한다(shared/lib/device.ts)
  roofDetail.value = device.facade.roof ? 1 : 0
  m.userData.switches = { roofDetail, roofCalm, townFlash }
  const at = wallAttributes()
  const isRoof = yes(at.mat.equal(uint(1))).toVar()
  const type = float(at.fam)
  const is = (k: number) => yes(abs(type.sub(k)).lessThan(0.5))
  const p = positionWorld.xz.add(vec2(float(at.seed).mul(0.0048), float(at.seed).mul(0.0015)))
  const fu = vec2(dFdx(at.u), dFdy(at.u)).length().toVar('roofFootU')
  const fv = vec2(dFdx(at.v), dFdy(at.v)).length().toVar('roofFootV')
  const foot = max(fu, fv)
  const n0 = noise('x', p, 0.16)
  const n1 = noise('y', p, 0.9)
  const n2 = noise('z', p, 5)
  const paint = yes(type.lessThan(0.5))
  const concrete = is(1)
  const metal = is(2)
  const tile = is(3)
  const paving = is(4)
  // 초록 방수 페인트는 짙고 어둡다. 사진(aerial_10)의 초록 옥상은 화면 값 (61, 91, 82)이다.
  // 형상 갈래가 지붕 색표를 짙게 고친 뒤에는 옛 곱 (0.3, 0.43, 0.38)이 두 번 누른 셈이 되어 볕 든 옥상이 (30, 66, 54)까지 내려갔다
  const greenish = saturate(at.color.y.sub(max(at.color.x, at.color.z).mul(1.04)).div(at.color.y.max(0.01)).mul(6)).mul(paint)
  // 새로 칠한 옥상은 볕을 받아 밝은 청록이고 낡은 옥상은 짙다. 한 가지로 두면 하늘에서 본 옥상이 모두 검은 초록 판이 된다(사진 aerial_12, 14)
  const fresh = hash3(uvec3(at.seed, uint(29), uint(13))).x.toVar('roofFresh')
  const deep = mix(vec3(1), vec3(0.76, 0.76, 0.8).mul(mix(float(0.9), float(2.1), fresh.mul(fresh))), greenish)
  let c: N = at.color.mul(deep).mul(n0.mul(0.24).add(0.88)).mul(n2.mul(0.05).add(0.975))
  // 낡은 페인트는 채도를 잃는다. 많이 닳은 옥상에만 콘크리트가 넓게 드러난다(잘게 얼룩지면 멀리서 네모 무늬로 보인다)
  const bare = stepBl(n1.mul(0.4).add(n0.mul(0.7)), mix(float(0.64), float(0.56), roofCalm), mix(float(0.8), float(0.95), roofCalm))
    .mul(stepBl(at.age, 0.35, 0.8))
    .mul(paint)
  c = mix(c, vec3(lum(c)).mul(vec3(1, 1, 0.96)), paint.mul(at.age).mul(0.3))
  c = mix(c, vec3(0.16, 0.158, 0.15).mul(n0.mul(0.3).add(0.85)), bare.mul(mix(float(0.75), float(0.42), roofCalm)))
  // 덧칠: 수십 m 크기의 넓은 자리가 조금 다른 색이다
  const recoat = stepBl(noise('x', p.add(vec2(37, 11)), 0.07), mix(float(0.52), float(0.4), roofCalm), mix(float(0.55), float(0.66), roofCalm))
    .mul(paint)
    .mul(roofDetail)
  c = mix(c, c.mul(vec3(0.8, 0.94, 0.88)), recoat.mul(mix(float(0.55), float(0.35), roofCalm)))
  // 물이 고였던 자리: 가운데는 어둡고 가장자리에 마른 먼지 띠가 남는다
  const pool = noise('y', p.add(vec2(5, 23)), 0.33)
  const wet = stepBl(pool, mix(float(0.6), float(0.52), roofCalm), mix(float(0.66), float(0.78), roofCalm))
  const rim = stepBl(abs(pool.sub(0.6)), 0.03, 0)
  const flatRoof = yes(type.lessThan(1.5)).mul(roofDetail)
  c = c
    .mul(
      wet
        .mul(mix(float(0.26), float(0.17), roofCalm))
        .mul(flatRoof)
        .oneMinus(),
    )
    .mul(
      rim
        .mul(mix(float(0.16), float(0.05), roofCalm))
        .mul(flatRoof)
        .add(1),
    )
  const stain = stepBl(abs(n1.sub(0.5)), 0.045, 0)
    .mul(mix(float(0.08), float(0.02), roofCalm))
    .add(stepBl(n0, mix(float(0.56), float(0.46), roofCalm), mix(float(0.74), float(0.84), roofCalm)).mul(0.16))
  c = c.mul(float(1).sub(stain.mul(yes(type.lessThan(1.5)))))
  // 먼 옥상의 설비: 실제 부품이 그려지지 않는 거리에서는 칸마다 뽑은 어두운 네모(설비와 그 그림자)와 밝은 네모(물탱크)가 대신한다
  const grid = vec2(at.u, at.v).div(2.9)
  const lot = hash3(uvec3(uint(floor(grid.x).add(8192)), uint(floor(grid.y).add(8192)), at.seed)).toVar('roofLot')
  const half = mix(float(0.16), float(0.3), lot.z)
  const off = grid.fract().sub(vec2(lot.y, lot.z).mul(0.4).add(0.3)).abs()
  const edge = vec2(fu, fv).div(2.9).max(1e-4)
  const box = saturate(half.sub(off.x).div(edge.x).add(0.5)).mul(saturate(half.sub(off.y).div(edge.y).add(0.5)))
  const away = smoothstep(PROPS.from, PROPS.to, positionWorld.sub(cameraPosition).length())
  const gear = box
    .mul(away)
    .mul(yes(type.lessThan(1.5)))
    .mul(roofDetail)
  c = c
    .mul(
      gear
        .mul(yes(lot.x.lessThan(0.08)))
        .mul(0.55)
        .oneMinus(),
    )
    .mul(
      gear
        .mul(yes(lot.x.greaterThan(0.975)))
        .mul(mix(float(0.7), float(0.3), roofCalm))
        .add(1),
    )
  // 골강판의 골, 기와 줄, 판석 줄눈
  const rib = stripes(at.u, 0.33, 0.1, fu)
  c = c.mul(float(1).sub(metal.mul(rib).mul(0.3)))
  c = mix(
    c,
    vec3(0.16, 0.075, 0.04),
    metal
      .mul(stepBl(n1, 0.6, 0.74))
      .mul(at.age)
      .mul(0.7),
  )
  const course = stripes(at.v, 0.34, 0.075, fv)
  const lap = stripes(at.u, 0.3, 0.045, fu)
  c = c.mul(float(1).sub(tile.mul(course.mul(0.45).add(lap.mul(0.22)))))
  const joint = max(stripes(at.u, 0.6, 0.018, fu), stripes(at.v, 0.6, 0.018, fv))
  c = c.mul(float(1).sub(paving.mul(joint).mul(0.4)))
  // 테두리: 벽 색에 빗물 자국만
  const wallN = noise('x', positionWorld.xz.add(positionWorld.y), 0.5)
  const streak = noise('z', vec2(positionWorld.x.add(positionWorld.z).mul(3), positionWorld.y.mul(0.25)), 1)
  // 난간과 옥탑의 윗면은 비와 먼지를 맞아 벽보다 어둡다. 벽색 그대로면 옥상마다 흰 테두리 선이 도드라진다(air 4, 8, 30)
  const wallColor = paintWall(at.color, at.seed)
    .mul(smoothstep(0.7, 0.95, normalWorld.y).mul(roofCalm).mul(0.34).oneMinus())
    .toVar('trimColor')
  const trim = mix(wallColor.mul(wallN.mul(0.32).add(0.84)), wallColor.mul(0.45), stepBl(streak, 0.52, 0.8).mul(at.age).mul(0.55))
  // 흰 지붕도 몇 해면 회색이다. 그대로 두면 큰 전시장과 물류 창고의 지붕이 하늘에서 흰 종이로 뜬다(air 29)
  const soot = lum(c).toVar()
  c = c.mul(mix(float(1), float(ROOF_WHITE).div(soot.max(0.01)), smoothstep(ROOF_WHITE * 0.8, ROOF_WHITE * 1.6, soot).mul(0.85)))
  // 중간 단계의 타일은 간판을 평균색 한 장으로 갖고 있다(export_tiles.py의 far_signs). 그리기를 늘리지 않으려고 지붕과 한 묶음에 든다
  const isSign = yes(at.mat.equal(uint(2))).toVar('farSign')
  const color = mix(mix(trim, c, isRoof), at.color.mul(0.76), isSign).toVar('roofColor')
  m.colorNode = color
  // 방수 페인트는 먼지가 앉아 무광이다. 0.5 안팎으로 두면 해를 마주 볼 때 옥상 전체가 희뿌연 민트 얼룩이 된다(air 30)
  // 금속 지붕은 건물마다 매끈함이 다르다. 한낮에는 평평한 지붕이 해를 되비춘다
  const sheen = hash3(uvec3(at.seed, uint(11), uint(3))).x
  m.roughnessNode = mix(
    float(0.72),
    mix(mix(mix(float(0.88), n1.mul(0.12).add(0.74), paint.mul(bare.oneMinus())), float(0.9), concrete), mix(float(0.5), float(0.85), sheen), metal),
    isRoof,
  )
  // 요철: 골과 기와 줄, 줄눈, 콘크리트의 잔 결. 화소가 3cm보다 작을 때만 읽힌다
  const height = metal
    .mul(rib)
    .mul(-0.018)
    .add(tile.mul(course).mul(-0.012))
    .add(paving.mul(joint).mul(-0.004))
    .add(
      n2
        .sub(0.5)
        .mul(0.004)
        .mul(yes(type.lessThan(1.5))),
    )
    .mul(isRoof)
    .mul(roofDetail)
    .mul(smoothstep(0.006, 0.03, foot).oneMinus())
  // 스테인리스 물탱크와 환기통: 해를 되비추는 각도로 놓인 몇 개만 번쩍인다. 칸은 화소보다 작아지지 않게 두 배씩 키운다
  const pitch = floor(log2(foot.mul(1.5 / 2.9).max(1))).exp2()
  const plot = floor(grid.div(pitch)).toVar()
  const steel = hash3(uvec3(uint(plot.x.add(8192)), uint(plot.y.add(8192)), at.seed.add(uint(57)))).x
  const small = mix(box, float(1), smoothstep(1, 2, pitch))
  m.normalNode = bump(height, normalView, positionView)
  const glow = signGlow(at.accent, at.age).mul(world.night).mul(isSign)
  const flash = away
    .mul(isRoof)
    .mul(small)
    .mul(sparkOf(foot.div(1.3)))
  applyCityLight(m, color, device.tier === 0 ? sunFlash(vec3(0, 1, 0), steel, flash, 'tank').add(glow) : glow)
  return m
}
