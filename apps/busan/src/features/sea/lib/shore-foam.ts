import { stepBl } from '../../../shared/tsl/math'
import { Fn, If, exp, float, floor, fract, max, mix, saturate, sin, smoothstep, sqrt, vec2, vec4, type N } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'

interface Input {
  p: N
  /** 물가까지 거리(m, 물이 +) */
  d: N
  beach: N
  swell: N
  on: N
  t: N
  n0: N
  n1: N
  footprint: N
  /** 0 = 눈높이, 1 = 수십 m 위. 원본의 항공 바다는 물가의 흰 띠가 넓고 부서지는 물결이 도톰하다 */
  high: N
  /** 파도 줄을 겹으로 늘리고 바위 해안의 거품을 넓히는 정도(0 = 1차의 가는 줄 하나) */
  surf: N
}

/** 너울의 주기(초) */
const PERIOD = 7.5
/** 포말이 닿는 가장 먼 거리(m) */
const REACH = 70

/**
 * 물가의 포말. 해변에서는 물마루가 얕아질수록 느려지며 밀려와 부서지고, 물가 선이 그 박자로 들락거린다.
 * 바위와 방파제에서는 너울이 부딪칠 때마다 거품이 번졌다 스러진다.
 */
export const shoreFoam = (input: Input) => {
  const out = Fn(() => {
    // 갈라지기 전에 값을 모두 구해 둔다. 가지 안에서 처음 계산되면 바깥에서 쓰는 같은 값이 비어 버린다
    const [p, d, beach, swell, on, n0, n1, footprint, high] = [
      input.p,
      input.d,
      input.beach,
      input.swell,
      input.on,
      input.n0,
      input.n1,
      input.footprint,
      input.high,
    ].map((v) => v.toVar())
    const t = input.t
    const surf = input.surf
    const result = vec4(0, -100, 1, 0).toVar()
    // 포말은 물가 70m 안에만 있다. 먼바다 화소는 그림 다섯 장을 읽지 않고 지나간다
    If(d.lessThan(REACH), () => {
      const wob = n1.sub(0.5).mul(16).add(n0.sub(0.5).mul(16))
      const drift = vec2(sin(t.mul(0.31)), sin(t.mul(0.23).add(1))).mul(0.5)
      const fl = maps.noise.sample(p.add(drift).mul(0.55 / 8)).z.toVar()
      const fine = maps.noise.sample(p.sub(drift.mul(0.6)).mul(1.9 / 8)).z.toVar()
      const jitter = vec2(fl, fine).sub(0.5).mul(1.6)
      const c1 = maps.voro.sample(p.add(jitter).mul(0.72 / 24)).w
      const c2 = maps.voro.sample(p.add(jitter.mul(0.6)).mul(2.4 / 24)).w
      // 거품의 그물 무늬는 가까이에서만 보인다. 멀어지면 그 평균 덮임으로 바꾼다
      const close = smoothstep(0.08, 0.5, footprint).oneMinus()
      const lace = mix(float(0.3), saturate(stepBl(c1, 0.16, 0.03).add(stepBl(c2, 0.16, 0.03).mul(0.7))), close)

      // 얕은 물에서 물결의 빠르기는 sqrt(g h): 해안에서 d만큼 떨어진 물마루가 닿기까지 걸리는 시간은 sqrt(d)에 비례한다
      const travel = sqrt(max(d.add(wob.mul(0.32)).add(3), 0)).mul(3.1)
      const phase = travel.add(t).div(PERIOD).toVar()
      const crest = floor(phase)
      const behind = fract(phase)
      const along = maps.noise.sample(p.mul(0.02 / 4).add(vec2(crest.mul(0.37), crest.mul(0.61)))).x
      const strong = stepBl(along, mix(float(0.4), float(0.26), surf), mix(float(0.58), float(0.48), surf))
      const front = smoothstep(0.93, 0.995, behind)
      const trail = exp(behind.mul(mix(float(-7), mix(float(-5), float(-3.6), surf), high)))
      const breaking = stepBl(d.add(wob.mul(0.6)), mix(float(46), float(62), surf), mix(float(12), float(34), surf)).mul(smoothstep(0.5, 3, d))
      const roller = max(front, trail.mul(mix(trail, float(1), high)))
        .mul(strong)
        .mul(breaking)
      const wash = trail.mul(strong).mul(breaking).mul(0.75)

      // 물가 선: 빨리 올라왔다가 천천히 물러난다. 바다 밑 지면은 모래색이 아니고 거리 그림도 1m쯤 틀리므로, 물러나도 모래 위에 머물게 한다
      const beat = t
        .div(PERIOD)
        .add(n0.mul(1.7))
        .add(n1.mul(0.5))
        .mul(2 * Math.PI)
      const run = sin(beat.add(sin(beat).mul(0.45)))
        .mul(0.5)
        .add(0.5)
      const edge = mix(
        float(-100),
        mix(float(-0.7), float(-3), run).add(fl.sub(0.5).mul(1.4)).add(n1.sub(0.5).mul(1.4)).min(-0.5),
        beach.mul(on).greaterThan(0.5).select(float(1), float(0)),
      )
      const inner = d.sub(edge)
      const lip = stepBl(inner.add(fine.sub(0.5).mul(1.6)), 1.7, 0.3)
      const film = stepBl(inner, mix(float(5), float(9), run), 0.6)
      // 갓 밀려온 거품은 두껍고, 물러나며 구멍이 숭숭 뚫린 그물로 풀린다
      const holes = mix(float(0.8), mix(lace.mul(0.7).add(fine.mul(0.6)), float(1), run.mul(0.75)), close)
      const shore = saturate(lip.mul(holes).add(film.mul(lace).mul(1.15)))
      // 높은 곳에서는 물가에 4~6m의 이어진 흰 띠가 보인다(원본 bsn_sea의 f0). 바다 쪽 가장자리만 들쭉날쭉하고 성기다
      const ragged = fl.sub(0.5).mul(5).add(n1.sub(0.5).mul(5))
      const band = stepBl(inner.add(ragged), mix(float(6.4), float(8.4), run), mix(float(2.6), float(4.6), run))
      const thick = band.mul(
        stepBl(fl.add(fine.mul(0.35)), 0.34, 0.6)
          .mul(0.35)
          .add(0.65),
      )
      const line = mix(saturate(lace.mul(0.6).add(stepBl(fine, 0.32, 0.6).mul(0.7))), stepBl(fl.add(fine.sub(0.5).mul(0.4)), 0.3, 0.55), high)
      const sandy = saturate(
        max(shore, thick.mul(high))
          .add(roller.mul(mix(float(0.75), line, close)))
          .add(wash.mul(lace)),
      )
        .mul(max(stepBl(fl, 0.26, 0.46).mul(0.6).add(0.4), thick.mul(high)))
        .mul(beach)

      // 바위와 방파제: 너울이 세게 드는 곳만 거품이 넓다. 항만 안은 가는 테두리만 남는다
      const surge = sin(
        t
          .mul((2 * Math.PI) / PERIOD)
          .add(n0.mul(19))
          .add(n1.mul(7)),
      )
        .mul(0.5)
        .add(0.5)
      const open = smoothstep(mix(float(0.35), float(0.28), surf), mix(float(0.95), float(0.75), surf), swell)
      const width = float(0.9).add(
        open
          .mul(
            surge
              .mul(surge)
              .mul(mix(float(5), float(10), surf))
              .add(mix(float(1.6), float(6), surf)),
          )
          .mul(n1.mul(1.6).add(0.2)),
      )
      // 부딪쳐 부서진 거품은 물러나는 물에 실려 바다 쪽으로 20m 남짓 얼룩으로 떠다닌다. 멀수록 넘어야 할 문턱을 올려 덩어리째 성기게 한다.
      // 고르게 옅어지게 하면 거품이 아니라 안개처럼 보인다
      const away = max(d, 0).div(open.mul(24).add(6))
      const patch = fl.mul(0.6).add(fine.mul(0.25)).add(n1.mul(0.15)).add(surge.mul(0.06))
      const reachOut = away.mul(0.3).add(0.38)
      // 문턱의 폭이 좁으면(0.12) 가장자리가 잘린 흰 종이 조각을 뿌린 것처럼 보인다. 만 안의 교각 둘레는 물이 잔잔해 떠다니는 거품이 없다(gwangan_bridge_12)
      const drifting = stepBl(patch, reachOut.sub(0.04), reachOut.add(0.26))
        .mul(smoothstep(0.7, 1.15, away).oneMinus())
        .mul(mix(float(1), lace.mul(0.7).add(0.3), saturate(away.mul(1.6))))
        .mul(smoothstep(0.72, 0.92, swell))
        .mul(surf)
      const near = stepBl(d.add(fl.sub(0.5).mul(2.4)), width, 0)
      const hard = near
        .mul(mix(float(0.22), lace.mul(0.75).add(near.mul(near).mul(0.5)), open))
        .mul(stepBl(fine, 0.34, 0.56).mul(0.7).add(0.3))
        .add(drifting)
        .mul(beach.oneMinus())
        .mul(smoothstep(-1.6, -0.4, d))

      const amount = saturate(sandy.add(hard).mul(on)).mul(0.95)
      result.assign(vec4(amount, edge, fine.mul(0.5).add(fl.mul(0.4)).add(0.52), 0))
    })
    return result
  })().toVar('foam')
  return {
    amount: out.x,
    /** 해변에서 물이 닿은 끝(d의 값). 그보다 뭍 쪽은 그리지 않는다 */
    edge: out.y,
    /** 거품의 두께에 따른 밝기 */
    shade: out.z,
  }
}
