import { BufferAttribute, BufferGeometry, MeshPhysicalNodeMaterial, Vector3, type Group } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { MovingBatch, movingTransform } from '../../../shared/scene/moving-batch'
import { attribute, cos, float, normalLocal, positionGeometry, sign, sin, step, varying, vec3, type N } from '../../../shared/tsl/tsl'
import type { Route } from './fleet-routes'
import { light } from './solid-material'

/** 이 거리(m)까지 그린다. 더 멀면 한두 화소다 */
const UNTIL = 620
/** 날개의 두 마디: 어깨에서 손목까지, 손목에서 끝까지(m). 괭이갈매기의 날개 편 길이는 1.2m쯤이다 */
const ARM = 0.27
const HAND = 0.35
const SHOULDER = 0.05

/** 갈매기 떼가 맴도는 자리: 안벽, 북쪽 갯바위, 남쪽 바다, 방파제. boat면 그 어선의 뒤를 따른다 */
interface Flock {
  x: number
  z: number
  /** 떠 있는 높이와 맴도는 반지름(m) */
  high: number
  wide: number
  count: number
  boat?: number
}
const FLOCKS: Flock[] = [
  { x: -400, z: 150, high: 15, wide: 34, count: 9 },
  { x: 250, z: -370, high: 17, wide: 42, count: 8 },
  { x: -230, z: 40, high: 12, wide: 24, count: 5 },
  { x: 60, z: 470, high: 14, wide: 40, count: 6 },
  { x: 0, z: 0, high: 8, wide: 13, count: 10, boat: 3 },
]

/** 밤이 되면 이 시간(초)에 걸쳐 바깥으로 날아가고, 낮이 되면 거꾸로 돌아온다. 떼가 한꺼번에 떠나지 않게 저마다 LATE초까지 늦는다 */
const LEAVE = 50
const LATE = 10

/** 몸과 부리, 꽁지, 두 마디 날개. 정점의 wing.x는 어깨에서 바깥으로 간 거리(m), 부호가 좌우다 */
const createShape = () => {
  const pos: number[] = []
  const nrm: number[] = []
  const col: number[] = []
  const wing: number[] = []
  const idx: number[] = []
  const add = (p: number[], n: number[], c: number[], w = 0) => {
    pos.push(...p)
    nrm.push(...n)
    col.push(...c.map((v) => Math.round(Math.sqrt(v) * 255)), 255)
    wing.push(w)
    return pos.length / 3 - 1
  }
  const white = [0.82, 0.83, 0.82]
  const gray = [0.17, 0.185, 0.2]
  const black = [0.018, 0.018, 0.02]
  const yellow = [0.75, 0.46, 0.04]
  // 몸통: 앞뒤로 늘인 고리들. [앞, 위, 반지름, 색]
  const rings: [number, number, number, number[]][] = [
    [0.255, 0.012, 0.001, yellow],
    [0.215, 0.02, 0.012, yellow],
    [0.205, 0.022, 0.024, white],
    [0.165, 0.03, 0.036, white],
    [0.11, 0.022, 0.043, white],
    [0.03, 0.002, 0.066, white],
    [-0.06, 0, 0.058, white],
    [-0.15, 0.012, 0.03, white],
    [-0.19, 0.018, 0.013, white],
  ]
  const n = 8
  rings.forEach(([x, y, r, c], k) => {
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2
      // 등은 잿빛이다
      const back = Math.sin(a) > 0.35 && x < 0.08 && x > -0.13
      add([x, y + Math.sin(a) * r * 0.9, Math.cos(a) * r], [0, Math.sin(a), Math.cos(a)], back ? gray : c)
      if (k && i < n) {
        const o = (k - 1) * (n + 1) + i
        idx.push(o, o + n + 2, o + n + 1, o, o + 1, o + n + 2)
      }
    }
  })
  // 꽁지: 부채꼴. 끝 가까이에 검은 띠가 있다(괭이갈매기의 표)
  const fan = (x: number, w: number, c: number[]) => [-1, 0, 1].map((k) => add([x, 0.018, k * w], [0, 1, 0], c))
  const strip = (a: number[], b: number[]) => {
    for (let i = 0; i + 1 < a.length; i++) idx.push(a[i], a[i + 1], b[i], a[i + 1], b[i + 1], b[i])
  }
  strip(fan(-0.15, 0.022, white), fan(-0.225, 0.05, white))
  strip(fan(-0.225, 0.05, black), fan(-0.268, 0.066, black))
  strip(fan(-0.268, 0.066, white), fan(-0.285, 0.07, white))
  // 날개: 어깨에서 끝까지 [바깥 거리, 앞전, 뒷전]. 손목에서 앞으로 나왔다가 끝에서 뒤로 휜다
  const spans: [number, number, number][] = [
    [0, 0.075, -0.07],
    [0.13, 0.105, -0.07],
    [ARM, 0.13, -0.055],
    [ARM + 0.13, 0.1, -0.05],
    [ARM + 0.24, 0.045, -0.055],
    [ARM + HAND, -0.045, -0.062],
  ]
  for (const side of [-1, 1]) {
    let before: number[] | null = null
    spans.forEach(([d, front, rear], k) => {
      const tip = k >= 4
      const z = side * (SHOULDER + d)
      // 위는 잿빛, 뒷전은 흰 줄, 끝은 검다
      const rows = [
        [front, tip ? black : gray, 0.012],
        [front * 0.35 + rear * 0.65, tip ? black : gray, 0.02],
        [rear, tip ? black : white, 0.012],
      ] as [number, number[], number][]
      const now = rows.map(([x, c, y]) => add([x, 0.028 + y, z], [0, 1, 0], c, side * d))
      if (before) {
        if (side < 0) strip(before, now)
        else strip(now, before)
      }
      before = now
      // 뼈대가 없어 색이 갈리는 자리에 같은 점을 한 벌 더 둔다
      if (k === 3) before = rows.map(([x, , y], i) => add([x, 0.028 + y, z], [0, 1, 0], i === 2 ? gray : black, side * d))
    })
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3))
  g.setAttribute('col', new BufferAttribute(new Uint8Array(col), 4, true))
  g.setAttribute('wing', new BufferAttribute(new Float32Array(wing), 1))
  g.setIndex(idx)
  return g
}

/** 날갯짓: 어깨와 손목에서 꺾는다. 손은 팔보다 조금 늦게 따라온다. phase = 라디안, power = 0이면 활공(살짝 든 채로 편다) */
const flap = (v: N, phase: N, power: N, isNormal: boolean): N => {
  const w = attribute('wing', 'float')
  const side = sign(w)
  const d = w.abs()
  const arm = sin(phase).mul(0.62).mul(power).add(0.13)
  const hand = sin(phase.sub(1.05)).mul(0.62).mul(power).add(arm.mul(0.55)).sub(0.1)
  const bend = (a: N): N => vec3(v.x, v.y.mul(cos(a)).add(0), v.y.mul(sin(a)).mul(side).negate())
  const outer = step(ARM + 0.001, d)
  if (isNormal)
    return bend(arm.mul(outer.oneMinus()).add(hand.mul(outer)))
      .mul(step(0.0001, d))
      .add(v.mul(step(0.0001, d).oneMinus()))
  const inner = d.min(ARM)
  const rest = d.sub(ARM).max(0)
  // 어깨에서 접히는 만큼 바깥으로 간 거리가 준다
  const y = v.y.add(sin(arm).mul(inner)).add(sin(hand).mul(rest))
  const z = v.z.sub(w).add(side.mul(cos(arm).mul(inner).add(cos(hand).mul(rest))))
  return vec3(v.x, y, z)
}

const createMaterial = (ctx: CampusContext) => {
  const m = new MeshPhysicalNodeMaterial({ side: 2 })
  m.name = 'life-gull'
  const tint = attribute('iTint', 'vec4')
  const t = movingTransform((before) => flap(positionGeometry, before ? tint.y : tint.x, tint.z, false), flap(normalLocal, tint.x, tint.z, true))
  m.positionNode = t.position
  m.normalNode = t.normal
  const c = varying(attribute('col', 'vec4')).rgb
  const albedo = c.mul(c).toVar('gullColor')
  m.colorNode = albedo
  m.roughnessNode = float(0.75)
  light(m, ctx, albedo)
  return m
}

interface Bird {
  flock: number
  seed: number
  /** 떼의 가운데를 도는 빠르기(라디안/초)와 방향 */
  turn: number
  phase: number
  /** 날갯짓의 세기(0 = 활공) */
  power: number
  /** 떠난 지 몇 초인지(0이면 맴돈다). 떠나기 전에는 음수로 머뭇거린다 */
  gone: number
  now: number[] | null
}

/** 물가를 맴도는 갈매기. 몇 번 날갯짓하고 미끄러지기를 되풀이한다. 밤이 되면 쉬러 떠난다 */
export const createGulls = (ctx: CampusContext, routes: Route[], root: Group) => {
  const batch = new MovingBatch(createShape(), createMaterial(ctx), { name: 'gull', cast: false })
  root.add(batch.mesh)
  const birds: Bird[] = FLOCKS.flatMap((f, flock) =>
    Array.from({ length: Math.max(2, Math.round(f.count * ctx.quality.distance)) }, (_, i) => ({
      flock,
      seed: (flock * 7.31 + i * 2.399) % 100,
      turn: (i % 5 === 4 ? -1 : 1) * (0.2 + ((i * 0.37) % 1) * 0.1) * (26 / (f.wide + 10)),
      phase: i,
      power: 0,
      gone: 0,
      now: null,
    })),
  )
  const eye = new Vector3()
  const here = [0, 0]
  let time = 0
  let night = -1
  /** 떠나는 새가 멀어진 거리(m). 천천히 떼를 벗어나 곧게 날아간다 */
  const away = (gone: number) => (gone > 0 ? (11 * gone * gone) / (gone + 5) : 0)
  /** 지금부터 d초 뒤의 자리. 셈 하나로 정해 앞뒤 자리에서 방향과 기울기를 얻는다. 배를 따르는 떼는 그때의 배 뒤를 가운데로 삼는다 */
  const place = (b: Bird, f: Flock, d: number, leaving: number) => {
    const t = time + d
    let cx = f.x
    let cz = f.z
    if (f.boat !== undefined) {
      const { info } = routes[f.boat]
      routes[f.boat].place(d * info.speed - info.length * 0.9, here)
      ;[cx, cz] = here
    }
    const far = away(b.gone + d * leaving)
    const a = t * b.turn + b.seed * 6.3
    const r = f.wide * (0.45 + 0.4 * Math.sin(b.seed * 3.1) ** 2 + 0.22 * Math.sin(t * 0.17 + b.seed))
    return [
      cx + Math.cos(a) * r + Math.sin(t * 0.13 + b.seed * 2) * f.wide * 0.35 + Math.cos(b.seed) * far,
      Math.max(2.2, f.high * (0.72 + 0.4 * Math.sin(t * 0.21 + b.seed * 4) + 0.35 * Math.sin(b.seed * 9))) + far * 0.09,
      cz + Math.sin(a) * r * 0.85 + Math.cos(t * 0.11 + b.seed * 3) * f.wide * 0.35 + Math.sin(b.seed) * far,
    ]
  }
  return {
    update(dt: number) {
      time += dt
      batch.begin()
      const dark = ctx.night() > 0.5
      // 한 프레임에 크게 바뀌었으면 시간대를 바로 옮긴 것(첫 화면)이라 떠나는 모습을 보이지 않는다
      const snap = Math.abs(ctx.night() - night) > 0.3
      night = ctx.night()
      ctx.camera.getWorldPosition(eye)
      for (const b of birds) {
        const f = FLOCKS[b.flock]
        const goal = dark ? LEAVE : 0
        if (snap) b.gone = goal
        // 떠나기로 한 때부터 저마다 조금씩 늦게 떠난다
        else if (dark && b.gone === 0) b.gone = -Math.max(0.01, (b.seed * 0.618) % 1) * LATE
        else if (b.gone !== goal) b.gone = dark ? Math.min(LEAVE, b.gone + dt) : b.gone < 0 ? 0 : Math.max(0, b.gone - dt)
        const leaving = b.gone === goal ? 0 : dark ? 1 : -1
        const p = place(b, f, 0, leaving)
        if (b.gone >= LEAVE || Math.hypot(p[0] - eye.x, p[2] - eye.z) > UNTIL * ctx.quality.distance) {
          b.now = null
          continue
        }
        const q = place(b, f, 0.25, leaving)
        const s = place(b, f, 0.5, leaving)
        const yaw = Math.atan2(-(q[2] - p[2]), q[0] - p[0])
        const next = Math.atan2(-(s[2] - q[2]), s[0] - q[0])
        const rate = Math.atan2(Math.sin(next - yaw), Math.cos(next - yaw)) / 0.25
        const speed = Math.hypot(q[0] - p[0], q[2] - p[2]) / 0.25
        const climb = (q[1] - p[1]) / 0.25
        // 오를 때는 날갯짓하고, 내려올 때와 이따금은 미끄러진다
        const want = climb > 0.15 || Math.sin(time * 0.6 + b.seed * 5) > 0.35 ? 1 : 0
        b.power += (want - b.power) * Math.min(1, dt * 2.5)
        const phase = b.phase + dt * (17 + b.seed * 0.02) * (0.25 + 0.75 * b.power)
        const now = [...p, yaw]
        const roll = Math.max(-0.9, Math.min(0.9, Math.atan((-speed * rate) / 9.8)))
        batch.push(now, b.now ?? now, [Math.atan2(climb, Math.max(3, speed)) * 0.7, roll, 1 + Math.sin(b.seed) * 0.06, 0], [phase, b.phase, b.power, 0])
        b.now = now
        b.phase = phase > 628 ? phase - 200 * Math.PI : phase
      }
      batch.end()
    },
  }
}
