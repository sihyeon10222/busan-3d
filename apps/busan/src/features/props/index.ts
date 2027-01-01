import { Group, Vector3, type Mesh, type Object3D } from 'three/webgpu'
import type { Container } from '../../shared/lib/container'
import { device } from '../../shared/lib/device'
import { blocksClearing, type CreateFeature, type Feature } from '../../shared/lib/feature'
import { loadBin } from '../../shared/lib/loader'
import { spotsLevel } from '../../shared/lib/spots-level'
import { InstanceField } from '../../shared/scene/instance-field'
import { signBoards } from '../city'
import { boardReach, isBoard, streetScale } from './lib/board-reach'
import { CarField, loadCarPrototypes, type CarMode } from './lib/car-field'
import { ContainerYards } from './lib/containers'
import { createCoast } from './lib/coast'
import { BIG_ROCK, isStreetProp, toProto } from './lib/draw-distance'
import { Harbor, createWakes } from './lib/harbor'
import { isPerson, loadPropAssets } from './lib/prop-assets'
import { createContainerMaterial, createPropMaterial, eye, zoom } from './lib/prop-material'
import { createSpots } from './lib/spots'
import { readStreetSwitch } from './lib/street-switch'
import { decodePoints } from './lib/tile-points'
import { Walkers } from './lib/walkers'
import { Wires } from './lib/wires'

export { loadCarPrototypes, type CarMode } from './lib/car-field'
export { loadPropAssets, type PropAssets } from './lib/prop-assets'
export { createPropMaterial, FLAG } from './lib/prop-material'

/** 한 프레임에 타일 점을 풀어 넣는 데 쓰는 시간(ms) */
const BUDGET = 3
/** 옥상 부품은 빽빽해서 칸을 잘게 나눠야 단계 경계가 촘촘해진다 */
const CELL = 64

export interface PropsFeature extends Feature {
  /** 차를 다 그릴지, 세워 둔 차만 그릴지, 먼 차만 그릴지, 그리지 않을지 */
  setCars(mode: CarMode): void
  /** 항해 중인 배와 항적을 그릴지 */
  setMovingShips(on: boolean): void
  /** 멈춘 화면에서 사람의 시계를 몇 초 흘린다. 걸음의 자세를 이어 찍어 볼 때 쓴다 */
  advance(seconds: number): void
  /** 최근 측정값(ms)과 지금 그리는 개수 */
  stats(): Record<string, number>
}

/** 화각 앞을 비울 때 거리의 물건을 어림하는 반지름과 키(m) */
const THING = { radius: 0.6, height: 1.8 }

/** 도시의 작은 물건들: 옥상 설비, 가로등과 전봇대, 가게 앞의 물건과 걷는 사람, 바위, 차, 항만. */
export const create: CreateFeature = async (ctx) => {
  const level = spotsLevel(ctx.params)
  const [assets, harborBin, coastBin, spotsBin] = await Promise.all([
    loadPropAssets(),
    loadBin('props/harbor.bin'),
    loadBin('props/coast.bin'),
    // 없으면 볼거리만 빠진다
    level === 0 ? null : loadBin('props/spots.bin').catch(() => null),
  ])
  const material = createPropMaterial()
  const street = readStreetSwitch(ctx.params.get('street'), device.street)
  const jobs: { key: string; run: () => void }[] = []
  const later = (key: string, run: () => void) => void jobs.push({ key, run })
  const drop = (key: string) => {
    for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i].key === key) jobs.splice(i, 1)
  }

  // 타일 점에서 오는 세 묶음. 도시에 하나도 없는 종류는 원형을 만들지 않는다
  const layers = ['roof', 'street', 'misc'].map((group) => {
    const protos: ReturnType<typeof toProto>[] = []
    const at = assets.kinds[group].map((name) => {
      // 사람은 자리와 자세를 달리 계산해 walkers가 따로 그린다
      if (!assets.info[name] || name === 'tetrapod' || isPerson(name)) return () => -1
      const mine = isStreetProp(name)
      const share = mine ? streetScale(name, street.props) : 1
      if (share <= 0) return () => -1
      const first = protos.length
      const rock = name.startsWith('rock')
      protos.push(rock ? toProto(assets, name, 0) : toProto(assets, name, undefined, share))
      return (scale: number, x: number, y: number, z: number) =>
        (rock && scale >= BIG_ROCK) || (mine && !isBoard(name) && blocksClearing(ctx.clearings, x, z, THING.radius, y, THING.height)) ? -1 : first
    })
    const field = new InstanceField(protos, material, CELL)
    field.group.name = group
    return { field, id: assets.groups.indexOf(group), pick: (kind: number, scale: number, x: number, y: number, z: number) => at[kind]?.(scale, x, y, z) ?? -1 }
  })
  /** 다리처럼 먼 것을 올려다보는 화각. 항만의 큰 물건은 여기 서 있는 동안만 비켜 준다 */
  const clearings = ctx.clearings.filter((c) => c.reach > 100)
  const harbor = new Harbor(assets, harborBin, material, clearings)
  const yards = new ContainerYards(harborBin, createContainerMaterial(), clearings)
  const wakes = createWakes(harborBin)
  const wires = new Wires(
    { group: assets.groups.indexOf('street'), span: assets.kinds.street.indexOf('span'), drop: assets.kinds.street.indexOf('drop') },
    ctx.params.has('nowires') ? 0 : street.wires,
  )
  const walkers = new Walkers(
    assets,
    ctx.clearings,
    street.walkers,
    device.shadow.cascades >= 3,
    CELL,
    device.street.people && ctx.params.get('people') !== '0',
  )
  const coast = createCoast(coastBin, assets, material, later)
  const spots = spotsBin && createSpots(spotsBin, assets, material, street.props, level, level === 2 ? createPropMaterial(undefined, 'islets', true) : null)
  if (spots) harbor.hide(spots.hide)
  if (spots) walkers.stroll(spots.people, spots.top)
  // 바다의 반사(sea/lib/mirror.ts)는 이름이 props인 묶음을 건너뛴다. 물에 비쳐야 하는 것만 따로 둔다
  const small = new Group()
  small.name = 'props'
  small.add(...layers.map((l) => l.field.group), ...walkers.groups, yards.group, wakes)
  const waterside = new Group()
  waterside.name = 'harbor'
  waterside.add(...harbor.fields.map((f) => f.group), coast.field.group, ...(spots ? [spots.field.group] : []))
  if (spots?.gondolas) small.add(spots.gondolas.mesh)
  ctx.scene.add(small, waterside)

  const tiles = new Map<string, { data: Container; root: Object3D; wires?: Group }>()
  const clear = (id: string) => {
    drop(id)
    for (const l of layers) for (let q = 0; q < 4; q++) l.field.remove(`${id}/${q}`)
    walkers.remove(id)
  }
  const place = (id: string) => {
    const t = tiles.get(id)
    if (!t) return
    const data = t.data
    clear(id)
    for (const l of layers) {
      for (let q = 0; q < 4; q++) {
        later(id, () => {
          const b = decodePoints(data, l.id, CELL, q, l.pick)
          if (b) l.field.add(`${id}/${q}`, b)
        })
      }
    }
    later(id, () => walkers.add(id, data))
    if (t.wires) {
      t.wires.removeFromParent()
      for (const m of t.wires.children) (m as Mesh).geometry.dispose()
    }
    t.wires = wires.add(data, t.root)
  }
  ctx.onTile(
    (id, lod, data, root) => {
      // 중간 단계의 점은 큰 바위뿐이고 그것은 coast가 맡는다
      if (lod !== 'a') return
      tiles.set(id, { data, root })
      place(id)
    },
    (id) => {
      tiles.delete(id)
      clear(id)
    },
  )

  const at = new Vector3()
  const frozen = ctx.params.has('freeze')
  const fields = [...layers.map((l) => l.field), ...harbor.fields, coast.field, ...(spots ? [spots.field] : [])]
  let cars: CarField | null = null
  let carMode: CarMode = 'none'
  let carsLoading = false
  let skipped = 0
  let carData: Promise<Awaited<ReturnType<typeof loadCarPrototypes>> | null> | undefined
  const time = { add: 0, addMax: 0, jobMax: 0, update: 0, updateMax: 0 }
  const feature: PropsFeature = {
    name: 'props',
    setCars(mode) {
      if (mode === carMode) return
      carMode = mode
      cars?.field.group.removeFromParent()
      cars = null
      if (mode === 'none') return
      // 차 자료(1.5MB)는 정말 그릴 때만 받는다
      carData ??= loadCarPrototypes().catch((e: unknown) => {
        console.error('차 자료를 받지 못함', e)
        return null
      })
      carsLoading = true
      void carData.then((c) => {
        carsLoading = false
        if (!c || carMode !== mode) return
        cars = new CarField(c.data, assets, material, later, mode)
        small.add(cars.field.group)
      })
    },
    setMovingShips(on) {
      harbor.show(on)
      wakes.visible = on
    },
    advance: (seconds) => void (skipped += seconds),
    stats: () => ({
      ...time,
      roof: fields[0].instances,
      street: fields[1].instances,
      misc: fields[2].instances,
      walkers: walkers.instances,
      wireStrands: wires.strands,
      harbor: harbor.instances,
      coast: coast.field.instances,
      spots: spots?.field.instances ?? 0,
      cars: cars?.field.instances ?? 0,
      containerFaces: yards.faces,
      queued: jobs.length,
    }),
    busy: () => jobs.length > 0 || carsLoading,
    update(dt) {
      ctx.camera.getWorldPosition(at)
      eye.value.copy(at)
      const t0 = performance.now()
      while (jobs.length && performance.now() - t0 < BUDGET) {
        const t = performance.now()
        jobs.shift()!.run()
        time.jobMax = Math.max(time.jobMax, performance.now() - t)
      }
      const t1 = performance.now()
      // 망원으로 당기면 같은 물체가 크게 보이므로 그만큼 멀리까지 그린다
      const wide = Math.tan((ctx.camera.fov * Math.PI) / 360) * ctx.camera.aspect
      zoom.value = ctx.quality.distance * Math.min(3, Math.max(1, Math.tan(Math.PI / 6) / wide))
      signBoards.eye.value.copy(at)
      signBoards.reach.value = boardReach(street.props) * zoom.value
      if (cars) {
        cars.field.distance = cars.reach(ctx.quality.distance, zoom.value)
        cars.update(at, cars.field.distance)
        cars.field.update(ctx.camera)
      }
      coast.update(at, zoom.value)
      for (const f of fields) {
        f.distance = zoom.value
        f.update(ctx.camera)
      }
      const open = clearings.some((c) => Math.hypot(at.x - c.x, at.y - c.y, at.z - c.z) < 30)
      harbor.clear(open)
      yards.update(at, open, ctx.camera)
      wires.update(ctx.camera, ctx.renderer.domElement.height)
      // 멈춘 화면에서는 시계를 세워 다시 찍어도 같은 자리에 서 있게 한다
      walkers.update(ctx.camera, (frozen ? 0 : Math.min(dt, 0.1)) + skipped, ctx.night(), zoom.value)
      skipped = 0
      spots?.gondolas?.update(ctx.camera, frozen ? 0 : Math.min(dt, 0.1))
      const t2 = performance.now()
      if (t1 - t0 > 0.05) {
        time.add = t1 - t0
        time.addMax = Math.max(time.addMax, time.add)
      }
      time.update = time.update * 0.95 + (t2 - t1) * 0.05
      time.updateMax = Math.max(time.updateMax, t2 - t1)
    },
  }

  // 움직이는 차와 배를 맡는 traffic 기능이 함께 켜지면 겹치지 않게 비켜 준다. 주소의 cars=all|still|far|none이 먼저다
  const traffic = ctx.has('traffic')
  feature.setCars((ctx.params.get('cars') as CarMode | null) ?? (traffic ? 'far' : 'all'))
  if (traffic) feature.setMovingShips(false)
  return feature
}
