/**
 * 사람의 몸짓을 셈으로 만든다. 뼈대는 scripts/kit/person.py의 것(머리말로 온다)이고, 결과는 단계마다 뼈마다의 행렬이다.
 * 자리표: x = 앞, y = 위, z = 오른쪽. 발밑이 원점이고 몸은 제자리에 있다. 화면은 이 몸을 걸음의 빠르기로 옮긴다.
 *
 * 걸음은 발에서 시작한다. 땅에 닿은 점(뒤꿈치, 발바닥, 앞꿈치)이 몸의 빠르기 그대로 뒤로 가게 먼저 정하고, 다리는 거기에 맞춰 굽힌다.
 * 그래서 걷는 거리를 보폭으로 나눈 값을 위상으로 쓰면 디딘 발이 땅에서 미끄러지지 않는다.
 */
export type V3 = [number, number, number]
/** 3 x 3 행렬(행 우선) */
type M3 = number[]

export interface Skeleton {
  names: string[]
  /** 뼈마다의 시작 관절 */
  joints: V3[]
}
export interface Bone {
  /** 돌림과, 관절이 옮겨 간 자리 */
  turn: M3
  at: V3
}
export type Pose = Record<string, Bone>

const mul = (a: M3, b: M3): M3 => {
  const o = new Array(9).fill(0)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j]
  return o
}
const apply = (m: M3, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const size = (a: V3) => Math.hypot(...a)
const unit = (a: V3): V3 => scale(a, 1 / (size(a) || 1))

/** 앞뒤로 숙이기(+면 앞이 들린다), 좌우로 돌기(+면 왼쪽), 옆으로 기울기(+면 오른쪽이 내려간다) */
const pitch = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1]
const yaw = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)]
const roll = (a: number): M3 => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)]
const RIGHT: V3 = [0, 0, 1]

/** 뼈의 방향(시작에서 끝으로)과 경첩의 축으로 정한 자리표. 열이 앞, 위, 오른쪽 */
const frame = (dir: V3, hinge: V3): M3 => {
  const u = scale(unit(dir), -1)
  const h = unit(sub(hinge, scale(u, dot(hinge, u))))
  const f = cross(u, h)
  return [f[0], u[0], h[0], f[1], u[1], h[1], f[2], u[2], h[2]]
}
const flip = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
/** 쉬는 자세의 뼈(rest)를 dir 쪽으로 돌리는 행렬 */
const aim = (rest: V3, dir: V3, hinge: V3, restHinge: V3 = RIGHT): M3 => mul(frame(dir, hinge), flip(frame(rest, restHinge)))

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => t * t * (3 - 2 * t)
/** 양 끝의 값과 기울기를 지키는 곡선 */
const hermite = (a: number, da: number, b: number, db: number, t: number) => {
  const t2 = t * t
  const t3 = t2 * t
  return a * (2 * t3 - 3 * t2 + 1) + da * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + db * (t3 - t2)
}

/** 걸음의 결 */
export interface Walk {
  /** 한 발이 다시 닿을 때까지 가는 거리(m) */
  stride: number
  /** 팔 흔들기의 배율 */
  swing: number
  /** 골반과 어깨의 돌림 배율 */
  hips: number
  /** 휴대폰을 보며 걷는지, 오른손으로 가방끈을 잡았는지 */
  hold?: 'phone' | 'strap'
}

/** 한 발의 주기 가운데 땅에 닿아 있는 몫과, 그 안에서 뒤꿈치로 디디는 끝, 뒤꿈치가 들리는 때 */
const STANCE = 0.62
const HEEL = 0.1
const RISE = 0.36
/** 신발의 뒤꿈치와 앞꿈치가 땅에 닿는 점(쉬는 자세의 x) */
const HEEL_X = -0.085
const BALL_X = 0.118
/** 디딜 때 들린 발끝, 뗄 때 들린 뒤꿈치의 각(라디안) */
const TOE_UP = 0.33
const PUSH = 1.0

interface Foot {
  /** 발목의 자리 */
  x: number
  y: number
  /** 발의 기울기(+면 발끝이 들린다)와, 발가락 마디의 기울기 */
  tilt: number
  toe: number
}

/** 발 하나의 위상 p(0 = 뒤꿈치가 닿는 순간)에서의 자리. 몸이 제자리에 있으므로 디딘 점은 뒤로 간다 */
export const footAt = (p: number, w: Walk, ankle: V3): Foot => {
  /** 뒤꿈치가 닿는 자리: 디딘 동안의 가운데가 몸 조금 뒤에 오게 한다 */
  const heel0 = w.stride * 0.184
  const on = (q: number): Foot => {
    const heel = heel0 - w.stride * q
    if (q < HEEL) {
      const tilt = TOE_UP * (1 - smooth(q / HEEL))
      const r = apply(pitch(tilt), [ankle[0] - HEEL_X, ankle[1], 0])
      return { x: heel + r[0], y: r[1], tilt, toe: tilt }
    }
    if (q < RISE) return { x: heel + ankle[0] - HEEL_X, y: ankle[1], tilt: 0, toe: 0 }
    const t = (q - RISE) / (STANCE - RISE)
    const tilt = -PUSH * t * t * (1.35 - 0.35 * t)
    const r = apply(pitch(tilt), [ankle[0] - BALL_X, ankle[1], 0])
    return { x: heel + BALL_X - HEEL_X + r[0], y: r[1], tilt, toe: 0 }
  }
  if (p < STANCE) return on(p)
  // 떼어 든 발은 땅에서 떨어지고 닿는 순간의 빠르기를 이어받는다
  const e = 1e-3
  const span = 1 - STANCE
  const t = (p - STANCE) / span
  const a = on(STANCE - 1e-6)
  const b = on(0)
  const a0 = on(STANCE - e)
  const b1 = on(e)
  const slope = (k: 'x' | 'y') => [((a[k] - a0[k]) / e) * span, ((b1[k] - b[k]) / e) * span]
  const [vax, vbx] = slope('x')
  const [vay] = slope('y')
  const lift = 0.036 * Math.sin(Math.PI * t) ** 1.5
  return {
    x: hermite(a.x, vax, b.x, vbx, t),
    y: hermite(a.y, Math.min(0.12, vay), b.y, -0.02, t) + lift,
    tilt: t < 0.55 ? lerp(-PUSH, 0.1, smooth(t / 0.55)) : lerp(0.1, TOE_UP, smooth((t - 0.55) / 0.45)),
    toe: lerp(0, TOE_UP, smooth(t)) + 0.1 * Math.sin(Math.PI * t),
  }
}

/** 뼈대와 몸짓 하나로 뼈마다의 자리를 정하는 틀. 다리는 발에, 팔은 방향에 맞춘다 */
class Rig {
  private j: Record<string, V3>
  readonly pose: Pose = {}

  constructor(readonly s: Skeleton) {
    this.j = Object.fromEntries(s.names.map((n, i) => [n, s.joints[i]]))
  }

  joint(name: string) {
    return this.j[name]
  }

  set(name: string, turn: M3, at: V3) {
    this.pose[name] = { turn, at }
  }

  /** 부모에 붙은 채로 제 돌림을 갖는 뼈 */
  attach(name: string, parent: string, turn: M3) {
    this.set(name, turn, this.on(parent, this.j[name]))
  }

  /** 쉬는 자세의 한 점이 뼈를 따라 옮겨 간 자리 */
  on(bone: string, p: V3): V3 {
    const b = this.pose[bone]
    return add(b.at, apply(b.turn, sub(p, this.j[bone])))
  }

  /** 몸통: 골반의 자리와 돌림, 가슴의 돌림, 머리의 돌림 */
  trunk(hips: M3, at: V3, chest: M3, head: M3) {
    this.set('hips', hips, at)
    const mid = (a: M3, b: M3, t: number): M3 => {
      // 작은 각이라 행렬을 섞은 뒤 축을 다시 바로 세워도 된다
      const m = a.map((v, i) => lerp(v, b[i], t))
      const x = unit([m[0], m[3], m[6]])
      const y0: V3 = [m[1], m[4], m[7]]
      const y = unit(sub(y0, scale(x, dot(x, y0))))
      const z = cross(x, y)
      return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]
    }
    this.attach('spine', 'hips', mid(hips, chest, 0.5))
    this.attach('chest', 'spine', chest)
    this.attach('neck', 'chest', mid(chest, head, 0.45))
    this.attach('head', 'neck', head)
  }

  /** 다리: 발목이 정한 자리에 오게 무릎을 앞으로 굽힌다. turn = 발의 돌림(바깥으로 벌린 각은 out) */
  leg(side: 'R' | 'L', ankle: V3, tilt: number, toe: number, out: number) {
    const s = side === 'R' ? 1 : -1
    const [thigh, shin, foot, toes] = ['thigh', 'shin', 'foot', 'toe'].map((n) => n + side)
    const hip = this.on('hips', this.j[thigh])
    const a = size(sub(this.j[shin], this.j[thigh]))
    const b = size(sub(this.j[foot], this.j[shin]))
    const d = sub(ankle, hip)
    const l = Math.min(size(d), (a + b) * 0.9995)
    const u = unit(d)
    const spread = yaw(-s * out)
    const facing = apply(spread, [1, 0, 0])
    // 무릎이 향하는 쪽: 다리에 수직이고 앞을 보는 방향
    const ahead = unit(sub(facing, scale(u, dot(facing, u))))
    const cosA = (a * a + l * l - b * b) / (2 * a * l)
    const knee = add(hip, add(scale(u, a * cosA), scale(ahead, a * Math.sqrt(Math.max(0, 1 - cosA * cosA)))))
    const hinge = apply(spread, RIGHT)
    this.set(thigh, aim(sub(this.j[shin], this.j[thigh]), sub(knee, hip), hinge), hip)
    this.set(shin, aim(sub(this.j[foot], this.j[shin]), sub(ankle, knee), hinge), knee)
    this.set(foot, mul(spread, pitch(tilt)), ankle)
    this.attach(toes, foot, mul(spread, pitch(toe)))
  }

  /**
   * 팔: swing = 앞으로 든 각, wide = 옆으로 벌린 각, elbow = 팔꿈치를 굽힌 각, inward = 팔뚝을 몸 앞으로 모으는 각(라디안).
   * 가슴의 돌림을 따른다
   */
  arm(side: 'R' | 'L', swing: number, wide: number, elbow: number, inward = 0.05) {
    const s = side === 'R' ? 1 : -1
    const [upper, fore, hand] = ['arm', 'fore', 'hand'].map((n) => n + side)
    const chest = this.pose.chest.turn
    const at = this.on('chest', this.j[upper])
    const along = (a: number, b: number): V3 => [Math.sin(a) * Math.cos(b), -Math.cos(a) * Math.cos(b), s * Math.sin(b)]
    const hinge = apply(chest, RIGHT)
    const u = apply(chest, along(swing, wide))
    const f = apply(chest, along(swing + elbow, wide - inward))
    const restU = sub(this.j[fore], this.j[upper])
    const restF = sub(this.j[hand], this.j[fore])
    this.set(upper, aim(restU, u, hinge), at)
    const e = add(at, scale(unit(u), size(restU)))
    const turn = aim(restF, f, hinge)
    this.set(fore, turn, e)
    const w = add(e, scale(unit(f), size(restF)))
    this.set(hand, turn, w)
  }
}

const TAU = Math.PI * 2

/** 걸음의 한 순간. phase 0 = 오른발 뒤꿈치가 닿는 때 */
export const walkPose = (s: Skeleton, phase: number, w: Walk): Pose => {
  const r = new Rig(s)
  const c = Math.cos(TAU * phase)
  const n = Math.sin(TAU * phase)
  const reach = w.stride / 1.28
  // 두 발이 닿을 때 가장 낮고 한 발로 설 때 가장 높다. 무게는 디딘 쪽으로 옮겨 간다
  const bob = -0.024 * reach - 0.013 * reach * Math.cos(2 * TAU * (phase - 0.05))
  const lean = 0.018 * Math.sin(TAU * (phase - 0.05)) * w.hips
  const rest = r.joint('hips')
  const twist = 0.1 * reach * w.hips
  const hips = mul(yaw(twist * c), roll(-0.045 * w.hips * Math.sin(TAU * (phase - 0.03))))
  const down = w.hold === 'phone' ? 0.42 : 0.03
  const chest = mul(yaw(-twist * 1.15 * c), pitch(-0.045 - (w.hold === 'phone' ? 0.05 : 0)))
  r.trunk(hips, [rest[0], rest[1] + bob, lean], chest, mul(yaw(0.03 * Math.sin(TAU * phase * 1 + 1)), pitch(-down)))
  for (const [side, at] of [
    ['R', phase],
    ['L', phase + 0.5],
  ] as const) {
    const ankle = r.joint(`foot${side}`)
    const f = footAt(at % 1, w, ankle)
    const z = (side === 'R' ? 1 : -1) * 0.068
    r.leg(side, [f.x, f.y, z], f.tilt, f.toe, 0.09)
  }
  const swing = 0.4 * w.swing * reach
  /** 팔은 반대쪽 다리와 함께 나간다. 앞으로 갈 때 팔꿈치를 더 굽힌다 */
  const loose = (side: 'R' | 'L', k: number) => r.arm(side, -swing * k - 0.02 + 0.04 * w.swing, 0.13, 0.26 + 0.2 * w.swing * Math.max(0, -k) + 0.05, 0.1)
  loose('L', -c)
  if (w.hold === 'phone') r.arm('R', 0.42 + 0.015 * n, 0.1, 1.62, 0.32)
  else if (w.hold === 'strap') r.arm('R', 0.5, 0.2, 1.95, 0.42)
  else loose('R', c)
  return r.pose
}

export type StandKind = 'idle' | 'phone' | 'talk'

/** 서 있는 한 순간. 무게를 한쪽 다리에 싣고 천천히 흔들리며 숨을 쉰다. phase는 되풀이되는 한 바퀴다 */
export const standPose = (s: Skeleton, phase: number, kind: StandKind): Pose => {
  const r = new Rig(s)
  const a = TAU * phase
  const rest = r.joint('hips')
  const shift = 0.03 + 0.016 * Math.sin(a)
  const breath = 0.006 * Math.sin(a * 3)
  const hips = mul(yaw(0.05 + 0.03 * Math.sin(a)), roll(0.055))
  const look = kind === 'talk' ? 0.22 * Math.sin(a) + 0.1 * Math.sin(a * 2 + 1) : kind === 'idle' ? 0.35 * Math.sin(a + 0.6) : 0.04 * Math.sin(a)
  const nod = kind === 'phone' ? -0.46 : kind === 'talk' ? -0.05 + 0.05 * Math.sin(a * 4) : -0.03
  r.trunk(
    hips,
    [rest[0] - 0.012, rest[1] - 0.016, shift],
    mul(yaw(-0.04 + 0.03 * Math.sin(a + 1)), mul(roll(-0.035), pitch(-0.02 + breath))),
    mul(yaw(look), pitch(nod)),
  )
  const foot = r.joint('footR')
  r.leg('R', [-0.02, foot[1], 0.1], 0, 0, 0.12)
  // 쉬는 다리는 앞에 두고 무릎을 살짝 굽힌다
  r.leg('L', [0.075, foot[1], -0.13], 0, 0, 0.26)
  const sway = 0.03 * Math.sin(a + 2)
  if (kind === 'phone') {
    r.arm('R', 0.36 + 0.02 * Math.sin(a), 0.1, 1.68, 0.34)
    r.arm('L', 0.02 + sway, 0.13, 0.26, 0.12)
  } else if (kind === 'talk') {
    const wave = Math.max(0, Math.sin(a * 2 + 0.4))
    r.arm('R', 0.2 + 0.24 * wave, 0.16, 0.95 + 0.6 * wave + 0.12 * Math.sin(a * 5), 0.2 - 0.12 * wave)
    r.arm('L', 0.12 + sway, 0.13, 0.8 + 0.15 * Math.sin(a + 1), 0.3)
  } else {
    r.arm('R', -0.02 + sway, 0.12, 0.2, 0.08)
    r.arm('L', 0.03 - sway, 0.13, 0.24, 0.1)
  }
  return r.pose
}

/** 앉은 한 순간. 앉는 자리의 가운데가 원점이고 seat = 앉는 판의 높이(m) */
export const sitPose = (s: Skeleton, phase: number, phone: boolean, seat = 0.44): Pose => {
  const r = new Rig(s)
  const a = TAU * phase
  const rest = r.joint('hips')
  const under = rest[1] - r.joint('thighR')[1]
  const back = phone ? -0.2 : -0.06
  r.trunk(
    pitch(0.1),
    [-0.07, seat + 0.1 + under, 0],
    mul(yaw(0.03 * Math.sin(a)), pitch(back + 0.006 * Math.sin(a * 3))),
    mul(yaw(phone ? 0.04 * Math.sin(a) : 0.4 * Math.sin(a)), pitch(phone ? -0.52 : -0.02)),
  )
  const foot = r.joint('footR')
  r.leg('R', [0.36, foot[1], 0.115], 0, 0, 0.14)
  r.leg('L', [0.41, foot[1], -0.125], 0, 0, 0.18)
  if (phone) {
    r.arm('R', 0.5, 0.06, 1.35 + 0.02 * Math.sin(a), 0.42)
    r.arm('L', 0.42, 0.06, 1.2, 0.42)
  } else {
    r.arm('R', 0.42, 0.12, 0.72, 0.22)
    r.arm('L', 0.4, 0.12, 0.76, 0.22)
  }
  return r.pose
}

/** 뼈의 행렬: 쉬는 자세의 점 p를 turn * p + shift로 옮긴다. 행마다 네 값 */
export const matrixOf = (s: Skeleton, pose: Pose, bone: number): number[] => {
  const { turn, at } = pose[s.names[bone]]
  const j = apply(turn, s.joints[bone])
  return [turn[0], turn[1], turn[2], at[0] - j[0], turn[3], turn[4], turn[5], at[1] - j[1], turn[6], turn[7], turn[8], at[2] - j[2]]
}
