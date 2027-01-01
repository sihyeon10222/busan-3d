import { BufferAttribute, BufferGeometry, Vector3, type Group } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { EYE, type CampusContext } from '../../../shared/lib/feature'
import { loadBin } from '../../../shared/lib/loader'
import { Turnout } from '../../../shared/lib/turnout'
import { InView } from '../../../shared/scene/in-view'
import { contactSpot, createContactMaterial } from '../../../shared/scene/contact'
import { MovingBatch } from '../../../shared/scene/moving-batch'
import { bakeClips, rowOf, strideOf, type ClipName } from './clips'
import type { Skeleton, V3 } from './gait'
import { createPersonMaterial } from './person-material'
import { Walkers, Way, type Walker } from './walkers'

/** 걷는 사람의 수(품질 배율 1). 나란히 걷는 둘은 한 번에 센다 */
const COUNT = 58
/** 밤에 남는 몫: 걷는 사람, 서 있는 무리, 벤치 */
const AT_NIGHT = { walk: 0.3, stand: 0.25, sit: 0.15 }
/** 벤치에 사람이 앉은 몫 */
const SEATED = 0.5
/** 단계마다 그리는 거리(m). 품질 배율이 곱해진다 */
const UNTIL = [13, 42, 230]
/** 걷다가 서고 다시 걷는 몸짓을 섞는 시간(초) */
const BLEND = 0.4
/** 제자리걸음으로 돌아설 때 쉬는 몸짓을 섞는 몫. 걸음의 폭이 이만큼 준다 */
const SHUFFLE = 0.55
/** 카메라가 이보다 가까우면 사라진다(m). 코앞에서는 마네킹처럼 보인다 */
const TOO_CLOSE = 2.6
/** 이 안(m)에서 보이는 사람은 밤이 되어도 눈에서 벗어날 때까지 남는다 */
const NEAR = 40

/** 옷의 색(선형). 우리나라 대학생의 가을 옷차림에 흔한 무채색과 가라앉은 색 */
const TOPS = [
  [0.022, 0.023, 0.026],
  [0.55, 0.54, 0.5],
  [0.17, 0.175, 0.185],
  [0.03, 0.045, 0.1],
  [0.36, 0.28, 0.18],
  [0.05, 0.085, 0.06],
  [0.2, 0.045, 0.045],
  [0.28, 0.33, 0.4],
  [0.42, 0.36, 0.3],
  [0.075, 0.06, 0.055],
]
const BOTTOMS = [
  [0.022, 0.024, 0.03],
  [0.05, 0.075, 0.13],
  [0.11, 0.16, 0.24],
  [0.33, 0.26, 0.17],
  [0.1, 0.1, 0.1],
  [0.02, 0.02, 0.022],
]
const BAGS = [
  [0.02, 0.02, 0.023],
  [0.04, 0.05, 0.08],
  [0.16, 0.15, 0.13],
  [0.2, 0.11, 0.055],
]
/** 제복: 흰 셔츠와 짙은 남색 바지, 검은 구두 */
const UNIFORM = { top: [0.74, 0.75, 0.76], bottom: [0.012, 0.015, 0.028] }

interface Body {
  name: string
  fem: number
  bag: boolean
  coat: boolean
  uniform: boolean
}

interface Person {
  body: number
  scale: number
  tint: number[]
  low: number[]
  more: number[]
  /** 걷는 몸짓과 쉬는 몸짓 */
  move: ClipName
  still: ClipName
  walker: Walker | null
  now: number[]
  old: number[] | null
  /** 쉬는 몸짓의 빠르기(바퀴/초)와 어긋남 */
  tempo: number
  seed: number
  /** 쉬는 몸짓이 섞인 정도 */
  calm: number
  row: number
}

/** 캠퍼스의 보도를 걷고, 모여 서고, 벤치에 앉은 사람들. 자리와 수는 추정이고 특정한 사람을 본뜨지 않았다 */
export const createPeople = async (ctx: CampusContext, root: Group) => {
  const sharp = !ctx.quality.smallTextures
  const [ways, bodies, near] = await Promise.all([loadBin('life/ways.bin'), loadBin('life/people.bin'), sharp ? loadBin('life/people_near.bin') : null])
  const head = bodies.head as unknown as { bones: string[]; joints: V3[]; span: number; people: Body[] }
  const skeleton: Skeleton = { names: head.bones, joints: head.joints }
  const clips = bakeClips(skeleton)
  const reach = UNTIL.map((u) => u * ctx.quality.distance)
  const material = createPersonMaterial(ctx, clips, head.span)

  const shape = (c: Container, pre: string) => {
    const g = new BufferGeometry()
    const part = (name: string, attr: string, normalized: boolean) => {
      const s = c.head.sections.find((q) => q.name === `${pre}_${name}`)!
      g.setAttribute(attr, new BufferAttribute(c.data[s.name] as Uint8Array, s.comps, normalized))
    }
    part('pos', 'position', true)
    part('nrm', 'normal', true)
    part('col', 'col', true)
    part('bone', 'bone', false)
    part('wt', 'wt', true)
    g.setIndex(new BufferAttribute(c.data[`${pre}_idx`], 1))
    return g
  }
  /** 사람마다 단계 셋. 가까운 원형을 받지 않는 화질은 중간 단계를 그 자리에 쓴다 */
  const batches = head.people.map((b, i) => {
    const mid = shape(bodies, `m${i}l0`)
    const far = shape(bodies, `m${i}l1`)
    return [near ? shape(near, `m${i}l0`) : mid, mid, far].map((g, l) => {
      const batch = new MovingBatch(g, material, { name: `person/${b.name}/${l}`, cast: true, extra: ['iAnim', 'iLow', 'iMore'] })
      root.add(batch.mesh)
      return batch
    })
  })

  let seed = 20261231
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]
  const make = (move: ClipName | null, still: ClipName, allow: (b: Body) => boolean): Person => {
    let body = Math.floor(random() * head.people.length)
    while (!allow(head.people[body])) body = Math.floor(random() * head.people.length)
    const b = head.people[body]
    const shade = 0.75 + random() * 0.5
    const top = b.uniform ? UNIFORM.top : pick(TOPS).map((v) => v * shade)
    const bottom = b.uniform ? UNIFORM.bottom : pick(BOTTOMS)
    return {
      body,
      // 원형의 키는 1.74m다
      scale: (b.fem ? 1.62 : 1.745) / 1.74 + (random() - 0.5) * 0.07,
      tint: [...top, 0.86 + random() * 0.22],
      low: [...bottom, random() < 0.72 ? 0.7 + random() * 0.6 : 2.2 + random() * 2.4],
      more: [...pick(BAGS), b.uniform || b.name.startsWith('shirt') ? 0.02 : pick([0.6, 0.5, 0.04, 0.3])],
      move: move ?? (random() < 0.16 ? 'texting' : b.bag && random() < 0.35 ? 'strap' : b.fem ? 'stroll' : 'walk'),
      still,
      walker: null,
      now: [0, 0, 0, 0],
      old: null,
      tempo: 0.055 + random() * 0.05,
      seed: random(),
      calm: move ? 0 : 1,
      row: 0,
    }
  }

  // 걷는 사람
  const all = ways.data.way as Int16Array
  const { scale, routes, stand, sit } = ways.head as unknown as {
    scale: number[]
    routes: { n: number; closed: boolean }[]
    stand: number[][][]
    sit: number[][]
  }
  let from = 0
  const crowd = new Walkers(
    routes.map((r) => {
      const pts = new Float32Array(r.n * 3)
      for (let i = 0; i < r.n; i++, from++) pts.set([all[from * 4] / scale[0], all[from * 4 + 1] / scale[0], all[from * 4 + 2] / scale[1]], i * 3)
      return new Way(r.closed, pts)
    }),
    random,
  )
  const walkers: Person[][] = []
  while (crowd.list.length < COUNT * ctx.quality.distance) {
    const party = crowd.add(random() < 0.3).map((w) => {
      const p = make(null, random() < 0.5 ? 'phone' : 'idle', () => true)
      p.calm = 0
      if (w.mate && p.move === 'texting') p.move = head.people[p.body].fem ? 'stroll' : 'walk'
      p.walker = w
      return p
    })
    walkers.push(party)
  }
  // 선 사람과 앉은 사람: 자리는 자료가 정하고, 화질이 낮으면 앞에서부터 덜 쓴다
  const groups = stand.slice(0, Math.round(stand.length * Math.min(1, ctx.quality.distance))).map((g) =>
    g.map((at, i) => {
      const p = make(null, g.length === 1 ? (random() < 0.7 ? 'phone' : 'idle') : i === 0 || random() < 0.45 ? 'talk' : 'idle', () => true)
      p.now = [at[0], at[2], at[1], at[3]]
      p.calm = 1
      return p
    }),
  )
  const benches = sit
    .filter(() => random() < SEATED * Math.min(1, ctx.quality.distance))
    .map(([x, z, y, a]) => {
      const couple = random() < 0.4
      return (couple ? [-0.34, 0.34] : [(random() - 0.5) * 0.5]).map((side) => {
        const p = make(null, couple || random() < 0.4 ? 'sit' : 'sit-phone', (b) => !b.coat && b.name !== 'hoodie_m' && b.name !== 'hoodie_f')
        // 벤치의 긴 쪽은 보는 방향의 옆이다
        p.now = [x + Math.sin(a) * side, y, z + Math.cos(a) * side, a + (couple ? -side * 0.35 : 0)]
        // 앉은 사람은 키가 달라도 엉덩이가 앉는 판에 닿아야 한다
        p.scale = 1 + (p.scale - 1) * 0.3
        p.calm = 1
        return p
      })
    })

  /** 발밑의 그늘 */
  const under = new MovingBatch(contactSpot(0.85), createContactMaterial(true, 0.6, [0.05, 0.05]), { name: 'person-contact' })
  under.mesh.receiveShadow = false
  root.add(under.mesh)

  /** 드나드는 단위(나란히 걷거나 모여 선 사람은 함께)와, 갈래마다의 나와 있는 정도 */
  const parties = { walk: walkers, stand: groups, sit: benches }
  const kinds = Object.keys(parties) as (keyof typeof parties)[]
  const turnout = Object.fromEntries(kinds.map((k) => [k, new Turnout(parties[k].length, random)])) as Record<keyof typeof parties, Turnout>

  const eye = new Vector3()
  const view = new InView()
  const block = { x: 0, z: 0 }
  let time = 0
  const pose = [0, 0, 1, 1]
  const anim = [0, 0, 0, 0]
  const ease = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  /** here = 나와 있는 정도(0~1) */
  const draw = (p: Person, here: number) => {
    const [x, y, z] = p.now
    const d = Math.hypot(x - eye.x, y + 1.1 - eye.y, z - eye.z)
    const k = reach.findIndex((u) => d < u)
    const show = here * ease(TOO_CLOSE - 0.5, TOO_CLOSE + 0.4, d) * ease(reach[2], reach[2] * 0.86, d)
    if (k < 0 || show <= 0) {
      p.old = null
      return
    }
    const rest = rowOf(p.still, time * p.tempo + p.seed)
    const gone = p.walker ? p.walker.gone / (strideOf(p.move) * p.scale) + p.seed : 0
    // 다 멈췄으면 쉬는 몸짓을 바탕으로 둔다. 섞는 셈은 같다
    const row = p.walker ? rowOf(p.move, gone) : rest
    // 한 바퀴를 넘어간 프레임은 이전 줄이 끝에 있어 거꾸로 감긴다. 그때는 이번 줄을 쓴다
    const before = Math.abs(row - p.row) < 8 ? p.row : row
    p.row = row
    pose[2] = p.scale
    pose[3] = show
    anim[0] = row
    anim[1] = p.old ? before : row
    anim[2] = rest
    anim[3] = p.walker ? p.calm : 0
    batches[p.body][k].push(p.now, p.old ?? p.now, pose, p.tint, anim, p.low, p.more)
    if (d < 70) under.push(p.now, p.old ?? p.now, [0, 0, 1, 0], [0, 0, 0, show])
    p.old = [...p.now]
  }
  return {
    update(dt: number) {
      time += dt
      ctx.camera.getWorldPosition(eye)
      view.aim(ctx.camera)
      const night = ctx.night()
      const seen = (party: Person[]) => {
        let state: 'hidden' | 'far' | 'near' = 'hidden'
        for (const { now } of party) {
          const d = Math.hypot(now[0] - eye.x, now[1] + 1 - eye.y, now[2] - eye.z)
          if (d > reach[2] || !view.has(now[0], now[1] + 1, now[2], 1.5)) continue
          if (d < NEAR) return 'near'
          state = 'far'
        }
        return state
      }
      for (const k of kinds) {
        const list = parties[k]
        turnout[k].update(dt, night, Math.ceil(list.length * (night > 0.5 ? AT_NIGHT[k] : 1)), (i) => seen(list[i]))
      }
      const onFoot = ctx.where.onFoot && Math.abs(eye.y - EYE - ctx.groundAt(eye.x, eye.z)) < 1.5
      block.x = eye.x
      block.z = eye.z
      walkers.forEach((party, i) => party.forEach((p) => (p.walker!.away = turnout.walk.here[i] === 0)))
      crowd.step(dt, onFoot ? block : null)
      for (const b of batches.flat()) b.begin()
      under.begin()
      for (const p of walkers.flat()) {
        const w = p.walker!
        p.now = [w.at[0], w.at[2], w.at[1], w.yaw]
        const calm = w.turning ? SHUFFLE : w.v < 0.25 ? 1 : 0
        p.calm += Math.max(-dt / BLEND, Math.min(dt / BLEND, calm - p.calm))
      }
      for (const k of kinds) parties[k].forEach((party, i) => party.forEach((p) => draw(p, turnout[k].here[i])))
      for (const b of batches.flat()) b.end()
      under.end()
    },
  }
}
