import { hash3, stepBl } from '../../../shared/tsl/math'
import { abs, exp, float, floor, fract, max, mix, saturate, select, sin, smoothstep, uint, uniform, uvec3, vec3, type N } from '../../../shared/tsl/tsl'
import { FLOW, gwangan, nightClock, show } from '../../../shared/tsl/bridge-show'
import { lampsOn, softCap } from '../../../shared/tsl/world'

import { screenScale } from './screen-scale'

/**
 * 다리와 랜드마크의 밤 조명. 실제 점등 영상이나 측정값이 프로젝트에 없어 색, 밝기, 움직임은 모두 연출이다.
 * 등의 자리만 원본 형상(가로등 간격, 행어 밴드 간격)을 따른다.
 */
export const ROLE = {
  none: 0,
  cable: 1,
  hanger: 2,
  truss: 3,
  tower: 4,
  lamp: 5,
  red: 6,
  stay: 7,
  pylon: 8,
  girder: 9,
  shaft: 10,
  canopy: 11,
  pier: 12,
  deck: 13,
  beacon: 14,
  crown: 15,
  plain: 16,
  under: 17,
  bridge: 18,
} as const

/** 원본의 발광 단위(nit) -> 선형 장면 단위 */
export const nits = (q: number) => (q / 683) * 0.045

const yes = (c: N) => select(c, float(1), float(0))

/** 광안대교 트러스의 안쪽(양쪽 바깥 면에서 0.8m 넘게 들어온 곳)이면 1 */
export const trussInside = (P: N): N => smoothstep(10.9, 11.6, abs(gwangan(P).n)).oneMinus()

/**
 * 역할마다 다른 빛. led = 스스로 빛나는 면의 휘도, wash = 투광등이 비추는 복사조도(재질 색을 곱한다).
 * role은 정점에서 온 정수(flat). pool은 상판에 떨어진 등불(제곱근, scripts/web/bridge_light.py)이고 역할이 bridge인 면에서만 읽는다.
 */
export const roleLight = (role: N, P: N, normal: N, albedo: N, pool: N): N => {
  const is = (k: number) => yes(abs(role.sub(k)).lessThan(0.5))
  const t = nightClock
  const g = gwangan(P)
  // 코앞에서는 등 하나하나가 작게 보인다. 멀리서 보던 밝기로 케이블 전체를 칠하면 형광등처럼 보인다
  const away = smoothstep(60, 420, P.sub(screenScale.eye).length())
  const flow = show(g.s.mul(FLOW.gwangan.along).add(t.mul(FLOW.gwangan.rate)))
  // 주케이블: 행어 밴드 간격(9.45m)의 절반마다 놓인 등과 그 사이의 옅은 빛
  const bead = stepBl(abs(fract(g.s.div(4.725)).sub(0.5)), mix(float(0.09), float(0.5), away), mix(float(0.05), float(0.3), away))
  const twinkle = hash3(uvec3(uint(floor(g.s.div(4.725)).add(4096)), uint(floor(t.mul(0.7))), uint(9))).x
  const cable = mix(vec3(1, 0.86, 0.66), flow, 0.45)
    .mul(bead.mul(0.8).add(away.mul(0.16).add(0.04)))
    .mul(twinkle.mul(0.35).add(0.75))
    .mul(nits(620))
  // 행어: 아래에서 위로 옅어지고 물결이 천천히 오르내린다
  const rise = sin(P.y.mul(0.09).sub(t.mul(0.5)).add(g.s.mul(0.02)))
    .mul(0.3)
    .add(0.7)
  const hanger = flow
    .mul(rise)
    .mul(away.mul(0.6).add(0.4))
    .mul(mix(float(1), float(0.35), smoothstep(50, 112, P.y)))
    .mul(nits(230))
  // 트러스 옆면: 바깥 부재(축에서 11.4m 넘게)만 비춘다
  const outer = smoothstep(10.9, 11.7, abs(g.n))
  const truss = flow.mul(outer.mul(0.85).add(0.06)).mul(2.6)
  const deckWarm = vec3(1, 0.78, 0.5)
  const tower = mix(vec3(0.62, 0.78, 1), flow, 0.6)
    .mul(
      exp(abs(P.y.sub(58)).div(-34))
        .mul(1.1)
        .add(exp(P.y.sub(7).max(0).div(-16)).mul(0.8))
        .add(0.1),
    )
    .mul(2.6)
  // 부산항대교: 케이블은 상판에서 주탑으로 갈수록 옅고, 주탑은 아래에서 비춘다
  const harborHue = show(P.y.mul(FLOW.harbor.up).add(t.mul(FLOW.harbor.rate)).add(FLOW.harbor.from))
  const stay = harborHue.mul(mix(float(1), float(0.3), smoothstep(60, 185, P.y))).mul(nits(120))
  const pylon = mix(vec3(0.7, 0.82, 1), harborHue, 0.55)
    .mul(exp(abs(P.y.sub(72)).div(-42)).add(0.25))
    .mul(2.6)
  const girder = mix(vec3(0.25, 0.5, 1), flow, 0.4).mul(1.6)
  const shaft = mix(show(P.y.mul(0.004).add(t.mul(0.02))), vec3(1, 0.9, 0.78), 0.12)
    .mul(smoothstep(56, 90, P.y).mul(0.7).add(0.3))
    .mul(1.8)
  const canopy = show(
    P.x
      .add(P.z)
      .mul(0.011)
      .add(sin(P.x.mul(0.05).add(t.mul(0.4))).mul(0.12))
      .add(t.mul(0.04)),
  ).mul(nits(46))
  const pier = vec3(0.75, 0.85, 1)
    .mul(exp(P.y.max(0).div(-9)))
    .mul(0.4)
  const deck = deckWarm
    .mul(
      sin(g.s.mul((2 * Math.PI) / 28.35))
        .mul(0.25)
        .add(0.75),
    )
    .mul(saturate(normal.y))
    .mul(3)
  const crown = vec3(1, 0.88, 0.7).mul(1.5)
  // 부산항·남항·영도대교의 상판: 노면, 차선, 연석, 보도, 난간이 같은 등불을 받는다
  const bridge = DECK_LAMP.mul(pool.mul(pool).mul(deckPools).add(DECK_FILL)).mul(is(ROLE.bridge))
  const wash = truss
    .mul(is(ROLE.truss))
    .add(tower.mul(is(ROLE.tower)))
    .add(pylon.mul(is(ROLE.pylon)))
    .add(girder.mul(is(ROLE.girder)))
    .add(shaft.mul(is(ROLE.shaft)))
    .add(pier.mul(is(ROLE.pier)))
    .add(deck.mul(is(ROLE.deck)))
    .add(crown.mul(is(ROLE.crown)))
  const led = cable
    .mul(is(ROLE.cable))
    .add(hanger.mul(is(ROLE.hanger)))
    .add(stay.mul(is(ROLE.stay)))
    .add(canopy.mul(is(ROLE.canopy)))
  // 해질녘에는 노출이 닫힌 만큼 더 켠다(lampsOn). 사진의 해질녘에도 다리 조명이 또렷하다
  // 주탑과 케이블은 노출을 곱하면 하얗게 차서 조명의 색이 사라진다. 화면 값의 상한 쪽에서 눌러 색을 남긴다
  return softCap(led.add(wash.mul(WASH).add(bridge).mul(albedo)).mul(lampsOn), LED_KNEE)
}

/** 상판 등불의 색(다리의 등은 도심의 나트륨등보다 희다) */
const DECK_LAMP = vec3(1, 0.8, 0.55)
/** 등 바로 밑의 복사조도. 0이면 상판에 등불이 떨어지지 않는다 */
export const deckPools = uniform(0.016)
/** 등 사이에서도 남는 되비친 빛 */
const DECK_FILL = 0.0018

/** 다리 조명이 화면에서 넘지 못하는 밝기(노출을 곱한 뒤의 선형값) */
const LED_KNEE = 1.1

/** 투광 조명의 세기를 밤 노출에 맞춘 배율(가로등 그림 lampLight와 같은 자릿수) */
const WASH = 0.0035

/** 스스로 빛나는 부재인가(멀리서 가늘어져도 밤에는 옅어지지 않게 하는 데 쓴다). */
export const isLed = (role: N): N =>
  max(max(yes(abs(role.sub(ROLE.cable)).lessThan(0.5)), yes(abs(role.sub(ROLE.hanger)).lessThan(0.5))), yes(abs(role.sub(ROLE.stay)).lessThan(0.5)))
