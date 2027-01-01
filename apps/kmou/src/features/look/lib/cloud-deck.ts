import { cloud } from '../../../shared/tsl/clouds'
import { Fn, If, Loop, bool, exp, float, max, min, mix, saturate, select, smoothstep, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { CEILING, type CloudDome } from './cloud-dome'

/** 구름이 공기에 묻히는 거리(m)와, 그리기를 멈추는 거리 */
const FADE = 26000
const REACH = 48000

/**
 * 구름 높이까지 올라간 카메라가 보는 뭉게구름. 하늘 그림(cloud-dome.ts)은 아래에서 올려다본 것이라 그 위에서는 쓸 수 없다.
 * 하늘 그림과 땅의 그늘이 읽는 것과 같은 자리(shared/tsl/clouds.ts)를 화면에서 바로 걸어, 올라가는 동안 구름의 자리가 바뀌지 않는다.
 * 낮게 나는 동안에는 셈을 통째로 건너뛴다. steady = 시간 누적이 없어 걸음을 흩으면 점이 그대로 보이는 화질.
 * (눈, 방향, 물체까지의 거리, 하늘인지, 잡음, 먼 공기의 색) -> (구름의 빛, 뒤가 비치는 몫)
 */
export const createDeck = (dome: CloudDome, steps: number, steady: boolean) => {
  return (eye: N, dir: N, len: N, isSky: N, jitter: N, air: N): N =>
    Fn(() => {
      const out = vec4(0, 0, 0, 1).toVar()
      const share = smoothstep(CEILING[0], CEILING[1], eye.y).toVar()
      If(share.greaterThan(0), () => {
        const slope = select(dir.y.abs().lessThan(1e-4), float(1e-4), dir.y).toVar()
        const a = cloud.base.sub(eye.y).div(slope)
        const b = cloud.base.add(cloud.tall).sub(eye.y).div(slope)
        const from = max(min(a, b), 0).toVar()
        const to = min(min(max(a, b), select(isSky, float(REACH), len)), REACH).toVar()
        If(to.greaterThan(from), () => {
          const sun = vec3(world.sunDir)
          const { beam, fill } = dome.light()
          const span = to.sub(from).div(steps).toVar()
          Loop(steps, ({ i }: { i: N }) => {
            const t = from.add(span.mul(float(i).add(steady ? jitter.mul(0.3).add(0.35) : jitter))).toVar()
            const p = eye.add(dir.mul(t)).toVar()
            const k = p.y.sub(cloud.base).div(cloud.tall).toVar()
            const thick = dome.puff(p, t.lessThan(14000)).toVar()
            If(thick.greaterThan(1e-5), () => {
              const kept = exp(thick.mul(span).negate()).toVar()
              // 해 쪽으로 두 걸음. 그쪽에 구름이 두꺼우면 그늘진 옆구리다
              const depth = dome
                .puff(p.add(sun.mul(70)), bool(false))
                .mul(120)
                .add(dome.puff(p.add(sun.mul(260)), bool(false)).mul(260))
                .toVar()
              const open = exp(depth.mul(-0.7))
                .mul(0.62)
                .add(exp(depth.mul(-0.12)).mul(0.38))
              const lit = beam.mul(open.mul(0.062)).add(fill.mul(saturate(k).mul(0.45).add(0.3)))
              const seen = mix(air, lit, exp(t.div(-FADE)))
              const gain = out.a.mul(kept.oneMinus())
              out.assign(vec4(out.rgb.add(seen.mul(gain)), out.a.mul(kept)))
            })
          })
          // 다 그리지 못하는 먼 구름은 툭 끊지 않고 공기에 묻는다
          out.assign(mix(vec4(0, 0, 0, 1), out, share.mul(smoothstep(REACH * 0.5, REACH, from).oneMinus())))
        })
      })
      return out
    })()
}
