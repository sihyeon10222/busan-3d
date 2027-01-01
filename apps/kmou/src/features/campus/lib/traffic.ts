import { MeshBasicNodeMaterial, PlaneGeometry, Vector3, type BufferGeometry, type DataArrayTexture, type Group } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { EYE } from '../../../shared/lib/feature'
import { loadBin } from '../../../shared/lib/loader'
import { Turnout } from '../../../shared/lib/turnout'
import { LightPoints, addLight } from '../../../shared/scene/light-points'
import { InView } from '../../../shared/scene/in-view'
import { MovingBatch, movingTransform } from '../../../shared/scene/moving-batch'
import { float, smoothstep, step, uv, vec3, vec4 } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { CONTACT_UNTIL, contactPlane, createContactMaterial } from '../../../shared/scene/contact'
import { createCarMaterial } from './materials'
import { STAND, TrafficSim, makeRandom, type Car, type Obstacle, type Zone } from './traffic-sim'

/** 달리는 차의 수(품질 배율 1). 밤에는 이만큼만 남긴다 */
const COUNT = 64
const AT_NIGHT = 0.45
/** 이 안(m)에서 보이는 차는 밤이 되어도 눈에서 벗어날 때까지 남는다 */
const NEAR = 110
/** 단계마다 그리는 거리(m). 먼 단계는 삼각형 140개라 멀리까지 남긴다 */
const UNTIL = [48, 170, 1500]
/** 바퀴축의 자리: 범퍼에서 안쪽으로(m) */
const AXLE = 0.86
/** 앞등이 땅을 비추는 자국을 그리는 거리(m)와 크기(길이, 폭) */
const BEAM = { until: 260, long: 13, wide: 5.2, power: 0.15 }
/** 차의 등: 세기(화면 밝기 x ㎡)와 반지름(m). 앞등은 앞을 본 쪽으로 쏠리고, 뒷등은 붉고 약하다 */
const LAMPS = { head: 9, tail: 0.9, radius: 0.09, white: [1, 0.94, 0.84], red: [1, 0.05, 0.03] }
/** 차체색(선형). 우리나라 도로의 차처럼 흰색과 은색, 검정이 대부분이다(scripts/build_props.py의 PAINT) */
const PAINT = [
  [0.9, 0.9, 0.9],
  [0.9, 0.9, 0.9],
  [0.75, 0.76, 0.78],
  [0.72, 0.73, 0.75],
  [0.05, 0.05, 0.06],
  [0.05, 0.05, 0.06],
  [0.3, 0.31, 0.33],
  [0.12, 0.2, 0.42],
  [0.5, 0.06, 0.06],
  [0.42, 0.4, 0.34],
]

/** 소리를 내는 차: 가까운 몇 대만, 이 거리(m) 안에서 */
const HEARD = { cars: 6, reach: 110 }

/** 버스의 길이, 폭의 반, 가운데에서 바퀴축까지(m) */
const BUS = { length: 10.8, half: 1.25, axle: 4.2 }
/** 이만큼(초) 서 있으면 막힌 것으로 친다 */
const STUCK = 45

export interface CarShape {
  /** 가까이, 중간, 멀리 */
  lods: BufferGeometry[]
}

interface Drawn {
  /** 자리(차례). 나와 있는 정도를 여기서 읽는다 */
  i: number
  car: Car
  tint: number[]
  now: number[]
  old: number[]
  /** 자리를 아직 정하지 않았으면 false */
  shown: boolean
}

/** 앞등이 땅에 만드는 밝은 자국. 앞쪽으로 넓어지며 사그라든다 */
const createBeamMaterial = () => {
  const m = new MeshBasicNodeMaterial()
  addLight(m)
  m.name = 'campus-beam'
  const t = movingTransform()
  m.positionNode = t.position
  // 드나드는 차의 불빛은 차와 함께 옅어진다. 넷째 값은 나와 있는 정도(0~1)이고 멈춤등이 켜졌으면 2를 더한 것이다
  const here = t.tint.a.sub(step(1.5, t.tint.a).mul(2))
  const u = uv().x
  const side = uv().y.sub(0.5).abs().mul(2)
  const width = u.mul(0.62).add(0.36)
  const pool = smoothstep(width, float(0), side)
    .mul(smoothstep(0, 0.3, u))
    .mul(smoothstep(1, 0.22, u))
  m.colorNode = vec4(vec3(1, 0.93, 0.8).mul(pool).mul(here).mul(BEAM.power).mul(world.night).div(world.exposure), 0)
  return m
}

/** 캠퍼스와 둘레의 찻길을 도는 차들. 길은 scripts/build_life.py가 만든다. 버스와 걷는 사람 앞에서 멈춘다. */
export const createTraffic = async (ctx: CampusContext, shapes: CarShape[], masks: DataArrayTexture, root: Group) => {
  // traffic=0이면 버스만 남긴다(성능을 견줄 때)
  const count = ctx.params.get('traffic') === '0' ? 0 : COUNT
  const c = await loadBin('campus/traffic.bin')
  const head = c.head as unknown as {
    scale: number[]
    lanes: { n: number; speed: number; next: number[] }[]
    zones: Zone[]
    rings?: number[][]
    bus?: { lanes: number[]; stops: { i: number; s: number }[] }
  }
  const all = c.data.lane_pos as Int16Array
  let from = 0
  const random = makeRandom(11)
  const sim = new TrafficSim(
    head.lanes.map((l) => {
      const pts = new Float32Array(l.n * 2)
      const high = new Float32Array(l.n)
      for (let i = 0; i < l.n; i++, from++) {
        pts[i * 2] = all[from * 4] / head.scale[0]
        pts[i * 2 + 1] = all[from * 4 + 1] / head.scale[0]
        high[i] = all[from * 4 + 2] / head.scale[1]
      }
      return { pts, high, speed: l.speed, next: l.next }
    }),
    head.zones,
    random,
    head.rings,
  )
  const lengths = shapes.map((s) => {
    const b = s.lods[0].boundingBox!
    return b.max.x - b.min.x
  })
  /** 차례마다의 차. 밤에 들어간 차의 자리는 null */
  const drawn: (Drawn | null)[] = Array.from({ length: Math.round(count * ctx.quality.distance) }, () => null)
  const turnout = new Turnout(drawn.length, random)
  const view = new InView()
  const material = createCarMaterial(ctx, masks, null, true)
  const batches = shapes.map((s, k) => s.lods.map((g, i) => new MovingBatch(g, material, { name: `traffic/${k}/${i}`, cast: i < 2 })))
  const plane = new PlaneGeometry(BEAM.long, BEAM.wide).rotateX(-Math.PI / 2).translate(BEAM.long / 2, 0.05, 0)
  const beams = new MovingBatch(plane, createBeamMaterial(), { name: 'traffic/beam' })
  beams.mesh.receiveShadow = false
  beams.mesh.renderOrder = 3
  const lights = new LightPoints('traffic')
  const dark = createContactMaterial(true)
  const under = shapes.map((s, k) => new MovingBatch(contactPlane(s.lods[0]), dark, { name: `traffic/under/${k}` }))
  for (const b of under) b.mesh.receiveShadow = false
  for (const m of [...batches.flat(), beams, ...under].map((b) => b.mesh).concat(lights.meshes)) root.add(m)

  const eye = new Vector3()
  const walker: Obstacle = { body: [[0, 0, 0.45]] }
  const front = [0, 0, 0]
  const rear = [0, 0, 0]
  const start = (i: number) => {
    const kind = Math.floor(random() * shapes.length)
    const car = sim.add(kind, lengths[kind])
    if (car) drawn[i] = { i, car, tint: [...PAINT[Math.floor(random() * PAINT.length)], 0], now: [0, 0, 0, 0], old: [0, 0, 0, 0], shown: false }
  }
  const seen = (d: Drawn) => {
    sim.place(d.car, -d.car.length / 2, front)
    const [x, z, y] = front
    const away = Math.hypot(x - eye.x, y - eye.y, z - eye.z)
    if (away > UNTIL[2] * ctx.quality.distance || !view.has(x, y + 0.8, z, 3.5)) return 'hidden'
    return away < NEAR ? 'near' : 'far'
  }
  /** 시간대에 맞춰 차를 내보내고 들인다 */
  const muster = (dt: number) => {
    const night = ctx.night()
    // 그래도 어딘가에서 서로 물려 오래 선 차는, 보이지 않을 때 다른 곳으로 옮긴다. 막힌 길이 줄줄이 늘어서지 않게 한다
    drawn.forEach((d, i) => {
      if (!d || d.car.still < STUCK || seen(d) !== 'hidden') return
      sim.remove(d.car)
      drawn[i] = null
      start(i)
    })
    drawn.forEach((d, i) => {
      if (d || !turnout.due(i)) return
      start(i)
      // 눈앞에 솟아나지 않게, 가까이 보이는 자리에 놓였으면 물리고 다음에 다시 고른다
      const made = drawn[i] as Drawn | null
      if (made && seen(made) === 'near') {
        sim.remove(made.car)
        drawn[i] = null
      }
    })
    turnout.update(dt, night, Math.round(drawn.length * (night > 0.5 ? AT_NIGHT : 1)), (i) => {
      const d = drawn[i]
      return d ? seen(d) : 'near'
    })
    drawn.forEach((d, i) => {
      if (d && turnout.here[i] === 0 && !turnout.due(i)) {
        sim.remove(d.car)
        drawn[i] = null
      } else if (!d && turnout.here[i] > 0) start(i)
    })
  }
  const bus = head.bus ? sim.addBus(BUS.length, BUS.half, head.bus.lanes, head.bus.stops, STAND) : null
  muster(0)
  // 서 있다가 한꺼번에 떠나는 모습이 처음 화면에 보이지 않게 미리 굴려 둔다
  if (bus) bus.route!.left += 20
  sim.step(20)

  let riding = false
  /** 지난 프레임의 버스 자리와 방위 */
  let busWas: number[] | null = null
  const pose = [0, 0, 1, 0]
  const heard: { away: number; d: Drawn }[] = []
  /** 앞뒤의 등 두 쌍. 보는 쪽에서 보이는 것만 단다 */
  const shine = (length: number, now: number[], old: number[], power: number, braking: boolean) => {
    const toward =
      ((eye.x - now[0]) * Math.cos(now[3]) - (eye.z - now[2]) * Math.sin(now[3])) / (Math.hypot(eye.x - now[0], eye.y - now[1], eye.z - now[2]) || 1)
    const front = toward > 0
    // 앞등은 앞으로 모은 빛이라 옆에서는 옅다
    const out = front ? LAMPS.head * (0.06 + 0.94 * toward ** 6) : LAMPS.tail * (braking ? 2.4 : 1) * (0.2 + 0.8 * -toward)
    const f = (length / 2 - 0.12) * (front ? 1 : -1)
    for (const side of [-0.66, 0.66]) {
      const at = (p: number[]) => [p[0] + Math.cos(p[3]) * f + Math.sin(p[3]) * side, p[1] + 0.68, p[2] - Math.sin(p[3]) * f + Math.cos(p[3]) * side]
      const [x, y, z] = at(now)
      lights.push(x, y, z, LAMPS.radius, front ? LAMPS.white : LAMPS.red, out * power, at(old), 0.25)
    }
  }
  const put = (d: Drawn) => {
    const { car } = d
    sim.place(car, -AXLE, front)
    sim.place(car, AXLE - car.length, rear)
    const x = (front[0] + rear[0]) / 2
    const z = (front[1] + rear[1]) / 2
    const base = Math.hypot(front[0] - rear[0], front[1] - rear[1]) || 1
    const dx = (front[0] - rear[0]) / base
    const dz = (front[1] - rear[1]) / base
    const [, , a] = front
    const [, , b] = rear
    const now = [x, (a + b) / 2, z, Math.atan2(-dz, dx)]
    d.old = d.shown ? d.now : now
    d.now = now
    d.shown = true
    pose[0] = Math.atan2(a - b, base)
    pose[3] = car.run % 5000
    const here = turnout.here[d.i]
    d.tint[3] = here + (car.braking ? 2 : 0)
    const away = Math.hypot(now[0] - eye.x, now[1] - eye.y, now[2] - eye.z)
    if (away < HEARD.reach && here > 0.5) heard.push({ away, d })
    const k = UNTIL.findIndex((u) => away < u * ctx.quality.distance)
    if (k >= 0) batches[car.kind][Math.min(k, batches[car.kind].length - 1)].push(now, d.old, pose, d.tint)
    if (away < CONTACT_UNTIL * ctx.quality.distance) under[car.kind].push(now, d.old, pose, d.tint)
    const night = world.night.value
    // 세단에서 버스까지 화면에 드는 차는 끝까지 등을 켠다. 차체는 1.5km에서 사라져도 불빛은 길을 따라 흐른다
    if (night > 0.05 && here > 0.02) shine(car.length, now, d.old, night * here, car.braking)
    if (away < BEAM.until && night > 0.05) {
      const reach = car.length / 2 - 0.4
      const at = (p: number[]) => [p[0] + Math.cos(p[3]) * reach, p[1], p[2] - Math.sin(p[3]) * reach, p[3]]
      beams.push(at(now), at(d.old), pose, d.tint)
    }
  }
  return {
    update(dt: number) {
      ctx.camera.getWorldPosition(eye)
      view.aim(ctx.camera)
      muster(dt)
      sim.obstacles = []
      if (!riding && ctx.where.onFoot && eye.y - EYE - ctx.groundAt(eye.x, eye.z) < 1.5) {
        walker.body[0][0] = eye.x
        walker.body[0][1] = eye.z
        sim.obstacles.push(walker)
      }
      sim.step(dt)
      for (const b of batches.flat()) b.begin()
      beams.begin()
      for (const b of under) b.begin()
      lights.begin()
      heard.length = 0
      for (const d of drawn) if (d) put(d)
      for (const b of batches.flat()) b.end()
      beams.end()
      for (const b of under) b.end()
      if (bus && world.night.value > 0.05) {
        sim.place(bus, -(BUS.length / 2 - BUS.axle), front)
        sim.place(bus, -(BUS.length / 2 + BUS.axle), rear)
        const at = [(front[0] + rear[0]) / 2, (front[2] + rear[2]) / 2, (front[1] + rear[1]) / 2, Math.atan2(rear[1] - front[1], front[0] - rear[0])]
        shine(BUS.length, at, busWas ?? at, world.night.value, bus.braking)
        busWas = at
      }
      lights.end()
      heard.sort((p, q) => p.away - q.away)
      for (const { d } of heard.slice(0, HEARD.cars)) ctx.soundLoop('car', { x: d.now[0], y: d.now[1] + 0.6, z: d.now[2] }, d.car.v, d.i)
    },
    /** 버스를 타고 있으면 true로. 타고 있는 사용자를 피해 서지 않게 한다 */
    ride(on: boolean) {
      riding = on
    },
    /** 버스의 지금 자리(차 가운데), 바라보는 방향, 빠르기, 정류장에 서 있는지. 앞뒤 바퀴가 디딘 두 점으로 정한다 */
    bus() {
      if (!bus) return null
      sim.place(bus, -(BUS.length / 2 - BUS.axle), front)
      sim.place(bus, -(BUS.length / 2 + BUS.axle), rear)
      const n = Math.hypot(front[0] - rear[0], front[1] - rear[1]) || 1
      return {
        x: (front[0] + rear[0]) / 2,
        y: (front[2] + rear[2]) / 2,
        z: (front[1] + rear[1]) / 2,
        dx: (front[0] - rear[0]) / n,
        dz: (front[1] - rear[1]) / n,
        pitch: Math.atan2(front[2] - rear[2], n),
        v: bus.v,
        standing: bus.v < 0.05 && bus.route!.left < STAND && bus.route!.left > 0,
      }
    },
  }
}
export type Traffic = Awaited<ReturnType<typeof createTraffic>>
