import { BufferAttribute, BufferGeometry, Vector3, type Group } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import type { CampusContext } from '../../../shared/lib/feature'
import { MovingBatch } from '../../../shared/scene/moving-batch'
import { createBoatMaterial } from './boat-material'
import { Route, type RouteInfo } from './fleet-routes'
import type { LightPoints } from '../../../shared/scene/light-points'
import { bearing, lightsOf, visible } from './nav-lights'
import { Wakes } from './wakes'

interface Shape {
  name: string
  lod: number
  /** 원형의 길이와 폭(m) */
  base: [number, number]
  start: number
  count: number
}
interface Anchored {
  kind: string
  length: number
  beam: number
  x: number
  z: number
  yaw: number
  /** 물양장에 묶인 배: 불을 켜지 않고 돌지 않는다 */
  moored?: boolean
}

/** 가까운 단계를 쓰는 거리: 배 길이의 몇 배까지 */
const NEAR = 9
/** 선체색(선형). 짙은 빨강, 남색, 초록, 흰색, 검정 */
const HULL = [
  [0.04, 0.1, 0.28],
  [0.3, 0.035, 0.03],
  [0.05, 0.2, 0.22],
  [0.6, 0.6, 0.58],
  [0.03, 0.04, 0.05],
  [0.05, 0.16, 0.12],
]
const LAMP = { red: [1, 0.05, 0.03], green: [0.05, 1, 0.35], white: [1, 0.95, 0.82] }

/**
 * 방파제 밖을 오가는 배와 묘박지에 닻을 내린 배. 물길은 scripts/build_life.py가 정한다(항로표지의 규칙은 지키되 배와 시각은 연출값).
 * 너울에 조금씩 흔들리고, 가는 배는 항적을 남기고, 밤에는 항해등을 켠다.
 */
export const createFleet = (ctx: CampusContext, c: Container, lights: LightPoints, root: Group) => {
  const position = new BufferAttribute(c.data.k_pos as Float32Array, 3)
  const normal = new BufferAttribute(c.data.k_nrm as Int8Array, 4, true)
  const color = new BufferAttribute(c.data.k_col as Uint8Array, 4, true)
  const material = createBoatMaterial(ctx)
  const shapes = new Map<string, { base: [number, number]; lods: MovingBatch[] }>()
  for (const s of c.head.groups as Shape[]) {
    const g = new BufferGeometry()
    g.setAttribute('position', position)
    g.setAttribute('normal', normal)
    g.setAttribute('col', color)
    g.setIndex(new BufferAttribute((c.data.k_idx as Uint16Array).slice(s.start, s.start + s.count), 1))
    if (!shapes.has(s.name)) shapes.set(s.name, { base: s.base, lods: [] })
    // 이름이 배의 종류로 시작해야 바다가 물에 비춘다(features/sea의 Mirror)
    const batch = new MovingBatch(g, material, { name: `${s.name}/${s.lod}`, cast: s.lod === 0 })
    shapes.get(s.name)!.lods.push(batch)
    root.add(batch.mesh)
  }
  const all = c.data.route_xz as Int16Array
  let from = 0
  const routes = (c.head.routes as RouteInfo[]).map((info, i) => {
    const r = new Route(info, all.subarray(from * 2, (from + info.n) * 2))
    // 처음 화면에서 큰 배가 방파제 사이를 지나는 중이 되게 한다. 작은 배는 고리의 여기저기에 있다
    r.s = info.closed ? r.length * ((i * 0.618) % 1) : r.length * (i % 2 ? 0.52 : 0.55)
    from += info.n
    return r
  })
  const anchored = c.head.anchored as Anchored[]
  const wakes = new Wakes(ctx, routes)
  root.add(wakes.mesh)

  const before = new Map<string, number[]>()
  const here = [0, 0]
  const eye = new Vector3()
  let time = 0
  const draw = (id: string, i: number, kind: string, length: number, x: number, z: number, yaw: number, size: number, still: boolean, dark = false) => {
    const shape = shapes.get(kind)
    if (!shape || size <= 0) return
    // 너울: 작은 배일수록 크게 흔들린다
    const w = Math.min(1, 26 / length)
    const now = [x, Math.sin(time * 0.72 + i * 2.1) * 0.32 * w, z, yaw]
    const pitch = Math.sin(time * 0.61 + i * 1.3) * 0.035 * w
    const roll = Math.sin(time * 0.83 + i * 0.7) * 0.055 * w
    const old = before.get(id) ?? now
    before.set(id, now)
    const scale = (length / shape.base[0]) * size
    const d = Math.hypot(x - eye.x, eye.y, z - eye.z)
    const k = d < Math.min(1500, length * NEAR + 160) * ctx.quality.distance ? 0 : 1
    shape.lods[Math.min(k, shape.lods.length - 1)].push(now, old, [pitch, roll, scale, 0], HULL[i % HULL.length].concat(0))
    if (dark || ctx.night() < 0.05) return
    const angle = bearing(yaw, eye.x - x, eye.z - z)
    const at = (p: number[], f: number, y: number, s: number) => [
      p[0] + (Math.cos(p[3]) * f + Math.sin(p[3]) * s) * length,
      p[1] + (y + f * pitch - s * roll) * length,
      p[2] + (-Math.sin(p[3]) * f + Math.cos(p[3]) * s) * length,
    ]
    for (const l of lightsOf(kind, still)) {
      if (!visible(l, angle)) continue
      const [px, py, pz] = at(now, ...l.at)
      lights.push(
        px,
        py,
        pz,
        length > 50 ? 0.3 : 0.12,
        LAMP[l.color],
        (l.color === 'white' ? 4.6 : 3.4) * (length > 50 ? 1 : 0.6) * ctx.night(),
        at(old, ...l.at),
      )
    }
  }
  return {
    routes,
    update(dt: number) {
      time += dt
      ctx.camera.getWorldPosition(eye)
      for (const s of shapes.values()) for (const b of s.lods) b.begin()
      routes.forEach((r, i) => {
        r.advance(dt)
        r.place(0, here)
        draw(`r${i}`, i, r.info.kind, r.info.length, here[0], here[1], r.yaw(), r.presence(), false)
      })
      // 닻을 내린 배는 조류를 따라 천천히 고개를 돌린다
      anchored.forEach((a, i) =>
        draw(`a${i}`, i + 7, a.kind, a.length, a.x, a.z, a.yaw + (a.moored ? 0 : Math.sin(time * 0.011 + i) * 0.07), 1, true, a.moored),
      )
      for (const s of shapes.values()) for (const b of s.lods) b.end()
      wakes.update(eye)
    },
  }
}
