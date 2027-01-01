import { Frustum, Matrix4, Sphere, Vector3 } from 'three/webgpu'
import { blocksClearing, type CreateFeature, type Feature } from '../../shared/lib/feature'
import { device } from '../../shared/lib/device'
import { loadBin } from '../../shared/lib/loader'
import { InstanceField, instanceTransform } from '../../shared/scene/instance-field'
import { FleetRoutes, type ShipInfo } from './lib/fleet-routes'
import { createLightPools, createShadowBlobs } from './lib/ground-marks'
import { LampPoints, PAIR_UNTIL } from './lib/lamp-points'
import { ParkedCars } from './lib/parked-cars'
import { ShipBatch, createShipMaterial } from './lib/ship-layer'
import { buildShips } from './lib/ship-shapes'
import { ShipWakes } from './lib/ship-wakes'
import { TrafficSim, type LaneCars } from './lib/traffic-sim'
import { paintTable } from './lib/vehicle-colors'
import { CAST, VehicleFleet, type Pose } from './lib/vehicle-fleet'
import { END, crowds, fadeToward, hides, shown, touches, type Sight } from './lib/vehicle-levels'
import { PARKED_NEAR, createShadowMaterial, createVehicleMaterial, fromField, fromStream } from './lib/vehicle-material'
import { buildModels } from './lib/vehicle-models'
import { ZoneWatch } from './lib/zone-watch'

/** 원형마다의 비율과, 이보다 느린 길에는 들이지 않는 속도(m/s) */
const MIX: Record<string, { share: number; minSpeed?: number }> = {
  sedan2: { share: 0.17 },
  sedan3: { share: 0.14 },
  suv2: { share: 0.16 },
  suv3: { share: 0.12 },
  hatch2: { share: 0.07 },
  taxi2: { share: 0.12 },
  van2: { share: 0.06 },
  truck_1t: { share: 0.065 },
  moto_rider: { share: 0.03 },
  bus2: { share: 0.045, minSpeed: 9 },
  truck_5t: { share: 0.015, minSpeed: 9 },
  // 가까이에서 볼 만한 모형이 없어 눈높이 구역의 큰길(15m/s)에는 들이지 않는다
  tractor_container: { share: 0.01, minSpeed: 18 },
}

/** 전조등과 미등의 높이(m), 미등이 벌어진 정도(폭의 절반에 대한 비율). 승용차는 차 높이의 비율로 어림한다 */
const LAMPS: Record<string, [number, number, number?]> = {
  van2: [0.73, 1.14, 0.92],
  bus2: [0.7, 1.06],
  truck_1t: [0.6, 0.72],
  truck_5t: [0.72, 0.94],
  tractor_container: [0.8, 0.9],
  moto_rider: [0.85, 0.75],
}

/** 세워 둔 차가 실시간 그림자를 드리우는 거리(m) */
const PARKED_CAST = 170
/** 세워 둔 차를 그리는 거리(m). 그 밖은 props가 맡는다 */
const PARKED_FAR = 1100
/** 차 밑의 그늘을 그리는 거리(m) */
const BLOB = 260
/** 앞길의 빛 웅덩이를 그리는 거리(m) */
const POOL = 110

export interface TrafficFeature extends Feature {
  /** 멈춰 둔 화면에서 교통만 몇 초 흘린다(화면 확인용) */
  advance(seconds: number): void
  readonly sim: TrafficSim
  readonly routes: FleetRoutes
  /** 최근 update에 든 시간(ms)과 그린 차의 수 */
  stats: { ms: number; cars: number; drawn: number }
}

/** 움직이는 차와 배, 세워 둔 차. */
export const create: CreateFeature = async (ctx) => {
  const zones = new ZoneWatch()
  const [lanes, modelBin, shipBin] = await Promise.all([
    loadBin('traffic/lanes.bin'),
    loadBin('traffic/models.bin'),
    loadBin('traffic/ships.bin'),
    zones.load(),
  ])
  const { models, masks } = buildModels(modelBin)
  const names = models.map((m) => m.name)
  const paint = names.map(paintTable)
  const sim = new TrafficSim(
    {
      pts: lanes.data.lane_pts as Float32Array,
      speed: lanes.data.lane_v as Float32Array,
      count: lanes.data.lane_n as Uint32Array,
      gap: lanes.data.lane_gap as Float32Array,
      stops: lanes.data.stops as Float32Array,
      links: lanes.data.links as Float32Array,
      conflicts: lanes.data.conflicts as Float32Array,
    },
    models.map((m) => {
      const xs = m.wheels.map((w) => w[0] - m.mid)
      return {
        length: m.size[0],
        ...MIX[m.name],
        overhang: xs.length > 1 ? ([m.size[0] / 2 - Math.max(...xs), m.size[0] / 2 + Math.min(...xs)] as [number, number]) : undefined,
      }
    }),
  )
  const look = { masks, scene: ctx.scene }
  const fleet = new VehicleFleet(
    models,
    createVehicleMaterial({ ...look, place: fromStream(), dither: false, name: 'car' }),
    createVehicleMaterial({ ...look, place: fromStream(), dither: false, far: true, name: 'car-far' }),
    createVehicleMaterial({ ...look, place: fromStream(), dither: true, name: 'car-dither' }),
    createShadowMaterial(),
  )
  const blobs = createShadowBlobs()
  const pools = createLightPools()
  const lamps = new LampPoints()
  const routes = new FleetRoutes(lanes.head.ships as ShipInfo[], lanes.data.ship_pts as Float32Array)
  const wakes = new ShipWakes(routes)
  const shipShapes = buildShips(shipBin)
  const shipMaterial = createShipMaterial()
  const shipBatches = shipShapes.map((s) => s.lods.map((g) => new ShipBatch(g, shipMaterial, false)))
  const group = fleet.group
  group.add(blobs.mesh, pools.mesh, lamps.mesh, lamps.streak, wakes.mesh, ...shipBatches.flat().map((b) => b.mesh))
  ctx.scene.add(group)

  const field = new InstanceField(
    models.map((m) => ({
      name: `parked-${m.name}`,
      lods: [
        { geometry: m.lods[2], until: 210 },
        { geometry: m.lods[3], until: 700 },
        { geometry: m.lods[4], until: PARKED_FAR },
      ],
    })),
    createVehicleMaterial({ ...look, place: fromField(instanceTransform()), dither: false, far: true, name: 'car-parked' }),
  )
  group.add(field.group)
  const parked = new ParkedCars(field, names, paint, (x, y, z) => zones.covers(x, z) || blocksClearing(ctx.clearings, x, z, 2.6, y, 2))
  const near = new Set<string>()
  let waiting = 0
  ctx.onTile(
    (id, lod) => {
      if (lod !== 'a') return
      near.add(id)
      waiting++
      void loadBin(`traffic/parked/${id}.bin`)
        .then(
          (c) => near.has(id) && parked.add(id, c),
          () => undefined,
        )
        .finally(() => waiting--)
    },
    (id, lod) => {
      if (lod !== 'a') return
      near.delete(id)
      parked.remove(id)
    },
  )

  /** 달리는 차의 빽빽함. 기기 단계가 정하고 주소의 cars=(0.2~2)가 덮어쓴다 */
  const density = Math.min(2, Math.max(0.2, Number(ctx.params.get('cars')) || device.street.cars))
  const frozen = ctx.params.has('freeze')
  const at = new Float32Array(5)
  const pose: Pose = { now: new Float32Array(4), old: new Float32Array(4), pitch: 0, roll: 0, steer: 0, alpha: 1, brake: false }
  const eye = new Vector3()
  const ahead = new Vector3()
  const frustum = new Frustum()
  const matrix = new Matrix4()
  const sphere = new Sphere()
  const lastPick = new Vector3(1e9, 0, 0)
  let lastReach = 0
  let frame = 0
  /** 차를 그리는 거리(m). 길 위에서는 먼 차가 건물에 가려 보이지 않으므로 높이 올라갈수록 멀리까지 본다 */
  const reach = () => {
    const up = eye.y - ctx.groundAt(eye.x, eye.z)
    const k = Math.min(1, Math.max(0, (up - 8) / 90))
    return (700 + ((ctx.night() > 0.3 ? 4200 : 3000) - 700) * k) * ctx.quality.distance
  }
  const laneDistance = (i: number) => {
    const b = sim.lanes[i].box
    return Math.hypot(Math.max(b[0] - eye.x, 0, eye.x - b[2]), Math.max(b[1] - eye.z, 0, eye.z - b[3]))
  }
  const pickLanes = () => {
    // 옮겨 가는 동안 가장자리에서 차가 툭 나타나지 않게 조금 넉넉히 켜 둔다
    const up = Math.max(0, eye.y - 40)
    const r = reach()
    sim.spacing = (0.78 + 0.22 * Math.min(1, up / 80)) / density
    sim.moveTo(eye.x, eye.z, Math.sqrt(Math.max(0, r * r - up * up)) + 150, up < 200 ? 450 : 0, up < 300 ? 420 : 0)
    lastPick.copy(eye)
    lastReach = r
  }
  const every = (i: number) => {
    const d = laneDistance(i)
    return d > 1500 ? 4 : d > 700 ? 2 : 1
  }

  /** 이번 프레임에 흐른 시간. 멈춘 화면에서는 무한대라 감추기가 곧바로 끝난다 */
  let step = 0
  const sight: Sight = { ahead: 0, side: 0, half: 0, wide: 0, facing: 0 }
  /** 차에서 본 카메라의 자리. 카메라가 지붕보다 한참 위면 null */
  const sightOf = (kind: number, now: ArrayLike<number>) => {
    const { size } = models[kind]
    if (eye.y - now[1] > size[2] + 1.2) return null
    const c = Math.cos(now[3])
    const s = -Math.sin(now[3])
    const dx = eye.x - now[0]
    const dz = eye.z - now[2]
    sight.ahead = dx * c + dz * s
    sight.side = dz * c - dx * s
    sight.half = size[0] / 2
    sight.wide = size[1] / 2
    sight.facing = -(dx * ahead.x + dz * ahead.z) / Math.max(1e-3, Math.hypot(dx, dz))
    return sight
  }

  const stats = { ms: 0, cars: 0, drawn: 0 }
  /** 차 한 대와 그에 딸린 그늘, 등, 빛 웅덩이를 묶음에 넣는다 */
  const draw = (kind: number, p: Pose, color: ArrayLike<number>, d: number, zoom: number, moving: boolean) => {
    const m = models[kind]
    const x = p.now[0]
    const y = p.now[1]
    const z = p.now[2]
    const yaw = p.now[3]
    const c = Math.cos(yaw)
    const s = -Math.sin(yaw)
    const half = m.size[0] / 2
    const wide = m.size[1] / 2
    if (p.alpha < 0.01) return
    stats.drawn++
    fleet.push(kind, p, color, d / zoom)
    if (moving && d < CAST && p.alpha > 0.5) fleet.shade(kind, p)
    if (d < BLOB) blobs.push(x, y, z, yaw, half + 0.28, wide + 0.36, p.pitch, p.alpha * Math.min(1, (BLOB - d) / 60))
    if (!moving || !lit) return
    const front = half * 0.97 + m.mid
    const rear = half * 0.985 - m.mid
    const rise = Math.sin(p.pitch)
    const [headAt, tailAt, apart = 0.7] = LAMPS[m.name] ?? [m.size[2] * 0.455, m.size[2] * 0.58]
    if (p.alpha > 0.5) {
      const pair = d < PAIR_UNTIL && m.size[1] > 1.2
      for (const q of pair ? [-1, 1] : [0]) {
        const o = q * wide * 0.7
        lamps.push(x + c * front - s * o, y + headAt + rise * front, z + s * front + c * o, yaw, false)
        const w = q * wide * apart
        lamps.push(x - c * rear - s * w, y + tailAt - rise * rear, z - s * rear + c * w, yaw, true)
      }
    }
    if (d < POOL) {
      const mid = 7.5
      const slope = p.slope ?? p.pitch
      const up = rise * front + Math.sin(slope) * mid
      pools.push(x + c * (front + mid), y + up, z + s * (front + mid), yaw, mid, 3, slope, p.alpha * Math.min(1, (POOL - d) / 40))
    }
  }
  let lit = false
  const inView = (p: ArrayLike<number>, kind: number) => {
    sphere.center.set(p[0], p[1] + 1, p[2])
    sphere.radius = models[kind].size[0] / 2 + 1
    return frustum.intersectsSphere(sphere)
  }

  let ease = 1
  /** 구역 안에서는 앞뒤 바퀴를 구역의 바닥에 올린다. 가장자리에서 툭 튀지 않게 천천히 따라간다 */
  const settle = (c: LaneCars, i: number, fresh: boolean) => {
    const half = models[c.kind[i]].size[0] * 0.3
    const dx = Math.cos(at[3]) * half
    const dz = -Math.sin(at[3]) * half
    const front = zones.floor(at[0] + dx, at[2] + dz)
    const rear = zones.floor(at[0] - dx, at[2] - dz)
    const on = !Number.isNaN(front + rear)
    const want = on ? (front + rear) / 2 - at[1] : 0
    // 다리와 지하차도는 구역의 땅과 높이가 크게 다르다
    const near = Math.abs(want) < 1.2
    c.lift[i] += ((near ? want : 0) - c.lift[i]) * (fresh ? 1 : ease)
    at[1] += c.lift[i]
    if (on && near) at[4] = Math.atan2(front - rear, half * 2)
  }

  const drawLanes = (zoom: number) => {
    const inZone = zones.any
    const r = reach()
    const q = ctx.quality.distance
    for (const c of sim.active.values()) {
      const b = sim.lanes[c.lane].box
      sphere.center.set((b[0] + b[2]) / 2, eye.y * 0.2, (b[1] + b[3]) / 2)
      sphere.radius = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + 60 + eye.y * 0.2
      if (!frustum.intersectsSphere(sphere) && laneDistance(c.lane) > 80) continue
      const lane = sim.lanes[c.lane]
      for (let i = 0; i < c.n; i++) {
        const guess = Math.abs(c.shown[i * 4] - eye.x) + Math.abs(c.shown[i * 4 + 2] - eye.z)
        if (guess > 600) sim.placeRoughly(c, i, at)
        else sim.place(c, i, at)
        const o = i * 4
        const prev = c.shown
        // 오래 그리지 않은 차라면 한 프레임에 갈 수 없는 거리가 되므로 이전 자리를 쓰지 않는다
        const fresh = !(Math.abs(prev[o] - at[0]) + Math.abs(prev[o + 2] - at[2]) < 4)
        if (inZone && guess < 900) settle(c, i, fresh)
        for (let k = 0; k < 4; k++) {
          pose.now[k] = at[k]
          pose.old[k] = fresh ? at[k] : prev[o + k]
          prev[o + k] = at[k]
        }
        const d = Math.hypot(at[0] - eye.x, at[1] - eye.y, at[2] - eye.z)
        if (d > r) continue
        const kind = c.kind[i]
        pose.pitch = at[4]
        const seen = d >= 340 || inView(at, kind)
        const near = d < 45 ? sightOf(kind, at) : null
        const hide = (!lane.to && lane.length - c.s[i] < END) || (near !== null && (hides(near, c.hide[i] > 0) || (frozen && crowds(near))))
        // 화면 밖이거나 옆과 뒤에 있으면 곧바로 바꾼다. 뒤에서 앞질러 온 차가 카메라를 지나는 동안 옅어지면 눈앞이 점무늬로 덮인다
        const inFront = seen && !(near !== null && near.facing < 0.3)
        c.hide[i] = fadeToward(c.hide[i], hide, inFront ? step : Infinity)
        if (!seen) {
          // 화면 밖이어도 그림자는 들 수 있다
          if (d < 70) fleet.shade(kind, pose)
          continue
        }
        pose.roll = c.s[i]
        if (lit && d < POOL) {
          const nose = models[kind].size[0] / 2
          const far = nose + 13
          const floor = inZone ? zones.floor(at[0] + Math.cos(at[3]) * far, at[2] - Math.sin(at[3]) * far) : NaN
          const y = Number.isNaN(floor) ? sim.heightAhead(c, i, 13) + c.lift[i] : floor
          pose.slope = Math.atan2(y - at[1] - Math.sin(at[4]) * nose, 13)
        }
        pose.steer = d < 90 ? sim.steer(c, i, at[3]) : 0
        pose.alpha = shown(c.hide[i]) * (1 - c.fade[i])
        pose.brake = c.brake[i] === 1
        const t = c.color[i] * 3
        if (d < 2600 * q) draw(kind, pose, paint[kind].subarray(t, t + 3), d, zoom, true)
        else if (lit) {
          stats.drawn++
          lamps.push(at[0], at[1] + 0.7, at[2], at[3], false)
          lamps.push(at[0], at[1] + 0.8, at[2], at[3], true)
        }
      }
    }
  }

  const shipKinds = routes.ships.map((q) => shipShapes.findIndex((s) => s.name === q.kind))
  const drawShips = (dt: number) => {
    routes.update(dt, (ship, { now, before }, i) => {
      const [x, y, z, yaw] = now
      const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z)
      const k = shipKinds[i]
      if (d > 9000 || k < 0) return
      const s = shipShapes[k]
      const sx = ship.length / s.base[0]
      const sz = ship.beam / s.base[1]
      const sy = Math.sqrt(sx * sz)
      shipBatches[k][d < 900 ? 0 : 1].push(now, before, ship.color, sx, sy, sz)
      if (!lit) return
      const mast = y + 4 + ship.length * 0.12
      lamps.push(x, mast, z, yaw, false, true)
      lamps.push(x, mast, z, yaw + Math.PI, false, true)
    })
    wakes.update(eye)
  }

  const feature: TrafficFeature = {
    name: 'traffic',
    sim,
    routes,
    stats,
    busy: () => waiting > 0 || zones.busy,
    advance(seconds) {
      for (let t = 0; t < seconds; t += 0.1) sim.step(0.1, every, frame + Math.round(t * 10))
      for (const c of sim.active.values()) c.shown.fill(NaN)
    },
    update(dt) {
      const t0 = performance.now()
      ctx.camera.getWorldPosition(eye)
      ctx.camera.getWorldDirection(ahead)
      const flat = Math.hypot(ahead.x, ahead.z) || 1
      ahead.set(ahead.x / flat, 0, ahead.z / flat)
      if (eye.distanceTo(lastPick) > 100 || Math.abs(reach() - lastReach) > 300) pickLanes()
      if (zones.update(ctx.scene)) parked.refresh()
      parked.step()
      frame++
      if (!frozen) sim.step(dt, every, frame)
      frustum.setFromProjectionMatrix(
        matrix.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse),
        ctx.camera.coordinateSystem,
        ctx.camera.reversedDepth,
      )
      // 망원으로 당기면 같은 차가 크게 보이므로 그만큼 멀리까지 자세한 단계를 쓴다
      const half = Math.tan((ctx.camera.fov * Math.PI) / 360) * ctx.camera.aspect
      const zoom = ctx.quality.distance * Math.min(3, Math.max(0.8, Math.tan(Math.PI / 6) / half))
      lit = ctx.night() > 0.25
      ease = frozen ? 1 : Math.min(1, dt * 5)
      step = frozen ? Infinity : dt
      stats.drawn = 0
      fleet.begin()
      for (const b of shipBatches.flat()) b.begin()
      blobs.begin()
      pools.begin()
      lamps.begin(eye)
      drawLanes(zoom)
      parked.near(eye, PARKED_CAST, (car, p, d) => {
        const seen = inView(p.now, car.kind)
        if (seen || d < 70) fleet.shade(car.kind, p)
        const near = d < 12 ? sightOf(car.kind, p.now) : null
        car.hide = fadeToward(car.hide, near !== null && (touches(near, 0.35) || (frozen && crowds(near, true))), step)
        p.alpha = shown(car.hide)
        if (seen && d < PARKED_NEAR) draw(car.kind, p, car.color, d, zoom, false)
      })
      drawShips(frozen ? 0 : dt)
      fleet.end()
      for (const b of shipBatches.flat()) b.end()
      blobs.end()
      pools.end()
      lamps.end()
      field.distance = ctx.quality.distance
      field.update(ctx.camera)
      stats.cars = sim.cars
      stats.ms = stats.ms * 0.95 + (performance.now() - t0) * 0.05
    },
  }
  return feature
}
