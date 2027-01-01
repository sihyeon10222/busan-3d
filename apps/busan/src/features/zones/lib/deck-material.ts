import { hash3 } from '../../../shared/tsl/math'
import { abs, dFdx, dFdy, float, floor, fract, max, mix, saturate, select, smoothstep, uint, uvec3, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { createGround, stepBl } from './ground-base'
import { line, noise, type Surfaces } from './surfaces'
import { DECK } from './vertex'
import type { ZoneLight } from './zone-light'

/** 널이 놓인 방향(라디안). 원본은 태종대 데크 하나뿐이라 재질에 적혀 있었다 */
const TURN = -1.02
const WIDTH = 0.145

/** 합성목 데크(tj:deck, par.x가 0)와 난간(tj:rail 또는 par.x가 1). 널 폭 14.5cm, 이음 2.4m. lib_tj_mats.py의 deck(). */
export const createDeckMaterial = (s: Surfaces, light: ZoneLight) =>
  createGround('zone-deck-ground', s, light, ({ at, is, P, n0, n1, n2 }, out) => {
    const rail = select(is(DECK['tj:rail']).or(at.par.x.greaterThan(0.5)), float(1), float(0)).toVar()
    const [c, sn] = [Math.cos(TURN), Math.sin(TURN)]
    const q = vec2(P.x.mul(c).sub(P.y.mul(sn)), P.x.mul(sn).add(P.y.mul(c))).toVar()
    const i = floor(q.y.div(WIDTH)).toVar()
    const shift = hash3(uvec3(uint(i.add(65536)), uint(1), uint(9))).x
    const along = q.x.div(2.4).add(shift).add(4096)
    const board = hash3(uvec3(uint(i.add(65536)), uint(floor(along)), uint(5))).x
    // 널은 멀리 뻗어 있어 화소가 세로로만 길다. 널을 가로지르는 쪽의 화소 폭으로 재야 몇 m 앞에서 이음이 사라지지 않는다
    const span = (x: N): N => max(dFdx(x).abs().add(dFdy(x).abs()), 1e-4)
    const gap = line(
      abs(fract(q.y.div(WIDTH)).sub(0.5))
        .oneMinus()
        .sub(0.5)
        .mul(WIDTH),
      float(0.011),
      span(q.y),
    )
      .max(line(abs(fract(along).sub(0.5)).oneMinus().sub(0.5).mul(2.4), float(0.01), span(q.x)))
      .mul(rail.oneMinus())
    // 나뭇결은 널을 따라 길게 늘인 노이즈다. 널 그림(weathered_planks)에는 그림 속의 널 이음이 있어 바닥이 타일처럼 쪼개져 보였다
    const fine = smoothstep(0.004, 0.03, span(q.y)).oneMinus()
    const grain = mix(float(0.5), noise('z', vec2(q.x.mul(2.5), q.y.mul(55).add(i.mul(3.1))), 1), fine).toVar()
    const groove = smoothstep(0.38, 0.46, abs(fract(q.y.div(0.0145)).sub(0.5)))
      .mul(rail.oneMinus())
      .mul(smoothstep(0.0015, 0.005, span(q.y)).oneMinus())
    const col = out.color
    col.mulAssign(mix(vec3(0.98, 1.17, 0.88), vec3(1), rail))
    col.mulAssign(
      mix(
        board.mul(0.62).add(0.64).mul(grain.mul(0.6).add(0.7)),
        noise('z', vec2(P.x.add(P.y).mul(4), P.x.sub(P.y)), 4)
          .mul(0.5)
          .add(0.75),
        rail,
      ),
    )
    col.mulAssign(n0.mul(0.4).add(0.8).mul(n2.mul(0.28).add(0.86)))
    const worn = stepBl(n0.mul(0.6).add(n1.mul(0.4)), 0.5, 0.64)
    col.assign(mix(col, vec3(0.235, 0.2, 0.175), worn.mul(0.34)))
    col.mulAssign(gap.mul(0.86).oneMinus().mul(groove.mul(0.2).oneMinus()))
    col.mulAssign(1.12)
    out.rough.assign(saturate(float(0.66).add(n1.mul(0.16)).sub(worn.mul(0.1))))
    out.spec.assign(0.7)
  })
