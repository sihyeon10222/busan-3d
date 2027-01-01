import { cos, float, max, mix, select, sin, smoothstep, vec3, type N } from '../../../shared/tsl/tsl'

/** 관절의 높이(m). scripts/web/street_people.py의 몸과 같아야 한다 */
const HIP = 0.9
const KNEE = 0.49
const ANKLE = 0.09
const SHOULDER = 1.4
const ELBOW = 1.13
/** 다리가 앞뒤로 벌어지는 각(라디안). 두 걸음의 길이는 2 x 0.88 x sin(각) x 2로 walkers.ts의 STEP_LENGTH와 맞아야 발이 미끄러지지 않는다 */
const SWING = 0.4

/** 옆을 지나는 축으로 앞뒤로 돌린다. 각이 +이면 아래쪽이 앞(+x)으로 간다 */
const swing = (p: N, pivot: number | N, a: N): N => {
  const [c, s] = [cos(a), sin(a)]
  const y = p.y.sub(pivot)
  return vec3(p.x.mul(c).sub(y.mul(s)), p.x.mul(s).add(y.mul(c)).add(pivot), p.z)
}
const turn = (n: N, a: N): N => vec3(n.x.mul(cos(a)).sub(n.y.mul(sin(a))), n.x.mul(sin(a)).add(n.y.mul(cos(a))), n.z)

/**
 * 걷는 자세. stride = 걸음의 위상(두 걸음에 2π), joint = 관절 번호(2 왼다리, 3 오른다리, 4 왼팔, 5 오른팔, 6 옷자락), ease = 걸음의 크기(0이면 서 있다).
 * 다리는 골반에서 흔들리고, 앞으로 나올 때 무릎을 굽히고, 뒤에 남을 때 뒤꿈치가 먼저 들린다. 팔은 반대쪽 다리와 함께 나온다.
 * 몸은 두 발이 벌어질수록 낮아져 디딘 발이 땅에서 뜨지 않는다.
 */
export const walkPose = (p: N, n: N, joint: N, stride: N, ease: N): { p: N; n: N } => {
  const is = (k: number) => joint.sub(k).abs().lessThan(0.5)
  const leg = is(2).or(is(3))
  const arm = is(4).or(is(5))
  const left = is(2).or(is(5))
  const phase = stride.add(select(left, float(0), float(Math.PI))).toVar()
  const forward = sin(phase).mul(SWING).mul(ease).toVar()

  // 다리: 발목 → 무릎 → 골반의 차례로 접는다. 허벅지 위쪽은 덜 돌려 바지가 골반에서 끊기지 않는다
  const lift = max(cos(phase.add(0.5)), 0).pow(2)
  const knee = lift.mul(0.95).add(0.06).mul(ease).toVar()
  const foot = forward.sub(knee).mul(-0.45).sub(max(forward, 0).mul(-0.35)).toVar()
  const kneeing = smoothstep(KNEE + 0.06, KNEE - 0.06, p.y)
    .mul(knee)
    .negate()
    .toVar()
  const footing = smoothstep(ANKLE + 0.03, ANKLE - 0.02, p.y)
    .mul(foot)
    .toVar()
  const hipping = smoothstep(HIP + 0.05, HIP - 0.16, p.y)
    .mul(forward)
    .toVar()
  const l = swing(swing(swing(p, ANKLE, footing), KNEE, kneeing), HIP, hipping)
  const ln = turn(n, footing.add(kneeing).add(hipping))

  // 팔: 어깨는 조금, 팔꿈치는 앞으로 나올 때 더 굽는다
  const reach = forward.mul(0.72).toVar()
  const bend = max(forward, 0)
    .mul(0.8)
    .add(0.16)
    .mul(mix(float(0.5), float(1), ease))
  const elbowing = smoothstep(ELBOW + 0.06, ELBOW - 0.06, p.y)
    .mul(bend)
    .toVar()
  const shouldering = smoothstep(SHOULDER + 0.04, SHOULDER - 0.08, p.y)
    .mul(reach)
    .toVar()
  const a = swing(swing(p, ELBOW, elbowing), SHOULDER, shouldering)
  const an = turn(n, elbowing.add(shouldering))

  // 허리 아래로 늘어진 옷자락은 벌어진 다리만큼 앞뒤로 퍼진다
  const spread = sin(stride).abs().mul(SWING).mul(ease)
  const down = max(float(HIP + 0.04).sub(p.y), 0)
  const hem = vec3(p.x.add(p.x.sign().mul(sin(spread)).mul(down).mul(0.8)), p.y, p.z)

  const posed = select(leg, l, select(arm, a, select(is(6), hem, p)))
  const sink = cos(spread)
    .oneMinus()
    .mul(HIP - 0.02)
  return { p: vec3(posed.x, posed.y.sub(sink), posed.z), n: select(leg, ln, select(arm, an, n)) }
}
