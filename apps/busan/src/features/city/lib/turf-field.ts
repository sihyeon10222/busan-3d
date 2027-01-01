import {
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  Matrix4,
  Mesh,
  Quaternion,
  Sphere,
  Vector3,
  type DataArrayTexture,
  type InstancedBufferGeometry,
  type Material,
  type PerspectiveCamera,
} from 'three/webgpu'
import { bladePatch } from '../../../shared/scene/blade-patch'
import { turfLook } from './ground-near-material'
import type { CityStreamer } from './city-streamer'
import { tileAt } from './floor-grid'
import { DATA_REACH } from './surface-codes'
import { createLitterMaterial } from './litter-material'
import { litterPatch } from './litter-patch'
import { CELL, grows, leanOf, WHOLE, pathCuts, soilHeight, toRoad, type Cut, type Probe } from './turf-ground'
import { createTurfMaterial, turf, type TurfRing } from './turf-material'
import type { WalkFloor } from './walk-floor'

/** 겹쳐 심는 겹. 가까울수록 칸(2 x 2m)에 많은 잎을 심고, 잎마다 다른 거리에서 줄어들어 겹이 바뀌는 선이 보이지 않는다 */
const RINGS: (TurfRing & { count: number; joints: number })[] = [
  { count: 6400, joints: 2, from: 1.5, to: 6.5, tall: 1, wide: 0.0052, px: 0.9 },
  { count: 2600, joints: 1, from: 5, to: 17, tall: 1.05, wide: 0.0056, px: 1.4 },
  { count: 620, joints: 1, from: 13, to: 34, tall: 1.12, wide: 0.006, px: 1.6 },
  { count: 170, joints: 1, from: 28, to: 52, tall: 1.2, wide: 0.007, px: 1.7 },
]
/** 칸마다의 낙엽, 잔돌, 잡초의 수(자리에 따라 셰이더가 골라 남긴다)와 그리는 거리(m) */
const LITTER_COUNT = { leaf: 14, stone: 8, weed: 14 }
const LITTER_FAR = 22
/** 이보다 가파른 칸(m/m)에는 낙엽과 잡초를 두지 않는다. 칸에 축대가 걸치면 높이가 벽의 중간으로 나와 벽에 붙은 것처럼 뜬다 */
const FLAT = 0.5
/** 이보다 높이(m) 날면 잎이 화소보다 작다 */
const CEILING = 34
/** 카메라가 서 있어도 이만큼의 프레임마다 다시 본다. 타일의 그림과 바닥의 높이가 늦게 올 수 있다 */
const RECHECK = 24
/** 한 프레임에 새로 살피는 칸의 수. 처음 닿은 풀밭은 몇 프레임에 걸쳐 찬다 */
const QUOTA = 420
/** 칸의 기억을 비우는 수. 한 번에 보는 칸은 3천 개 안쪽이다 */
const MEMORY = 24000

interface Cell {
  layer: number
  corners: [number, number, number, number]
  cut: Cut
  planted: boolean
  /** 낙엽과 잡초가 남을 만한 칸(풀밭, 벽 밑, 길가) */
  littered: boolean
  mid: number
}

/** 다른 난수열이면 되므로 짧은 것을 쓴다 */
const dice = (seed: number) => {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0
    return ((s ^ (s >>> 13)) >>> 0) / 4294967296
  }
}

/** 칸마다 한 번 그리는 묶음 하나 */
class Batch {
  readonly mesh: Mesh
  private at: InstancedBufferAttribute
  private corner: InstancedBufferAttribute
  private cut: InstancedBufferAttribute
  private n = 0

  constructor(
    private geometry: InstancedBufferGeometry,
    material: Material,
    readonly reach: number,
    name: string,
  ) {
    const room = Math.ceil((Math.PI * (reach * 1.3 + CELL * 2) ** 2) / CELL ** 2)
    const make = () => {
      const a = new InstancedBufferAttribute(new Float32Array(room * 4), 4)
      a.setUsage(DynamicDrawUsage)
      return a
    }
    geometry.setAttribute('iCell', (this.at = make()))
    geometry.setAttribute('iCorner', (this.corner = make()))
    geometry.setAttribute('iCut', (this.cut = make()))
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    this.mesh.matrixAutoUpdate = false
  }

  begin() {
    this.n = 0
  }

  push(x: number, z: number, turn: number, c: Cell) {
    if (this.n >= this.at.count) return
    this.at.setXYZW(this.n, x, z, turn, c.layer)
    this.cut.setXYZW(this.n, ...c.cut, 0)
    this.corner.setXYZW(this.n++, ...c.corners)
  }

  end() {
    for (const a of [this.at, this.corner, this.cut]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.n * 4)
      a.needsUpdate = this.n > 0
    }
    this.geometry.instanceCount = this.n
    this.mesh.visible = this.n > 0
  }
}

/**
 * 카메라 둘레의 풀밭에 진짜 풀잎을 세운다. CPU는 풀이 나는 칸(2 x 2m)의 목록과 네 모서리의 높이만 적고,
 * 자리와 빽빽함과 색은 정점 셰이더가 지면 재질과 같은 그림에서 읽는다. 풀이 없는 거리에서는 아무것도 그리지 않는다.
 */
export class TurfField {
  readonly group = new Group()
  private batches: Batch[]
  private litter: Batch
  private cells = new Map<number, Cell>()
  private lastFov = 0
  private frame = 0
  private probe: Probe
  private paths: ReturnType<typeof pathCuts>
  private tiles = new Map<number, { layer: number; west: number; north: number }>()
  /** 이번 프레임에 새로 살필 수 있는 칸의 수와, 못 살핀 칸이 남았는지 */
  private quota = 0
  private pending = true
  private lastEye = new Vector3(1e9, 0, 0)
  private lastTurn = new Quaternion()

  constructor(
    private streamer: CityStreamer,
    private floor: WalkFloor,
    /** 제 땅을 가진 구역이 덮은 자리인지 */
    private taken: (x: number, z: number) => boolean,
    /** 심는 거리의 배율(기기 단계) */
    private amount: number,
    /** 풀밭 위에 얹힌 산책로의 점들 */
    walks: readonly (readonly number[])[],
  ) {
    this.group.name = 'turf'
    this.paths = pathCuts(walks)
    turfLook.under.value = Math.min(1, amount)
    const colors: DataArrayTexture = streamer.near
    const data = streamer.nearData
    // 낮은 단계는 발밑의 가장 빽빽한 겹을 빼고 그 바깥 겹을 발밑까지 쓴다
    const rings = amount >= 1 ? RINGS : RINGS.slice(1)
    this.batches = rings.map((r, i) => {
      const batch = new Batch(bladePatch(r.count, r.joints, dice(i * 977 + 13)), createTurfMaterial(colors, data, r), r.to, `turf/${i}`)
      return batch
    })
    this.litter = new Batch(litterPatch(LITTER_COUNT, dice(71)), createLitterMaterial(colors, data, LITTER_FAR), LITTER_FAR, 'turf/litter')
    this.group.add(...this.batches.map((b) => b.mesh), this.litter.mesh)
    this.probe = {
      height: (x, z) => this.floor.at(x, z),
      road: (x, z) => {
        const at = this.indexAt(x, z)
        return at < 0 ? 9 : toRoad(this.pixels[at + 1])
      },
    }
  }

  private get pixels() {
    return this.streamer.nearData.texture.image.data as Uint8Array
  }

  /** 타일의 이름을 글자로 만들지 않는다. 한 번에 수천 번 부른다 */
  private tileOf(x: number, z: number) {
    const key = Math.floor(x / 1000 + 64) * 128 + Math.floor(z / 1000 + 64)
    let t = this.tiles.get(key)
    if (t === undefined) {
      const layer = this.streamer.nearLayerAt(x, z)
      t = { layer: layer >= 0 && this.streamer.nearData.has(layer) ? layer : -1, ...tileAt(x, z) }
      this.tiles.set(key, t)
    }
    return t
  }

  private indexAt(x: number, z: number) {
    const t = this.tileOf(x, z)
    return t.layer < 0 ? -1 : this.streamer.nearData.indexAt(t.layer, (x - t.west) / 1000, (z - t.north) / 1000)
  }

  /** 칸(남서가 아니라 북서쪽 모서리가 x, z)의 높이와 풀이 나는지. 아직 모르면 null */
  private look(i: number, j: number): Cell | null {
    const [x, z] = [i * CELL, j * CELL]
    const layer = this.tileOf(x + 1, z + 1).layer
    if (layer < 0) return null
    const key = (i + 8192) * 16384 + (j + 8192)
    const old = this.cells.get(key)
    if (old && old.layer === layer) return old
    if (this.quota <= 0) {
      this.pending = true
      return null
    }
    this.quota--
    const corners = [0, 1, 2, 3].map((k) => soilHeight(this.probe, x + (k & 1) * CELL, z + (k >> 1) * CELL))
    if (corners.some((h) => h === null)) return null
    const c = corners as [number, number, number, number]
    const lean = leanOf(c)
    const cut = this.paths(i, j)
    let planted = false
    let littered = false
    for (let a = 0; a < 3 && cut; a++)
      for (let b = 0; b < 3; b++) {
        const at = this.indexAt(x + 0.05 + a * 0.95, z + 0.05 + b * 0.95)
        if (at < 0) continue
        const road = toRoad(this.pixels[at + 1])
        planted ||= grows(this.pixels[at], lean, (this.pixels[at + 2] / 255) * DATA_REACH, road)
        littered ||= road > 0 && (road < 1.2 || this.pixels[at + 2] < 60)
      }
    const cell: Cell = { layer, corners: c, cut: cut ?? WHOLE, planted, littered: (planted || littered) && lean < FLAT, mid: (c[0] + c[1] + c[2] + c[3]) / 4 }
    if (this.cells.size > MEMORY) this.cells.clear()
    this.cells.set(key, cell)
    return cell
  }

  /** height = 땅에서 잰 카메라의 높이(m), clock = 바람의 시계(초) */
  update(camera: PerspectiveCamera, height: number, distance: number, lines: number, dt: number) {
    turf.before.value = turf.now.value
    turf.now.value += dt
    turf.reach.value = turfLook.span.value = distance * this.amount
    // 화소 하나가 1m 앞에서 덮는 너비. 멀어진 잎을 그만큼 넓혀 화소 사이로 사라지지 않게 한다
    turf.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / lines
    const still =
      camera.position.distanceTo(this.lastEye) < 0.3 &&
      Math.abs(camera.quaternion.dot(this.lastTurn)) > 0.99996 &&
      this.lastFov === camera.projectionMatrix.elements[0]
    if (still && !this.pending && ++this.frame % RECHECK) return
    this.lastEye.copy(camera.position)
    this.lastTurn.copy(camera.quaternion)
    this.lastFov = camera.projectionMatrix.elements[0]
    this.pending = false
    this.quota = QUOTA
    const m = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.tiles.clear()
    for (const b of [...this.batches, this.litter]) b.begin()
    if (height < CEILING) this.plant(camera, m)
    for (const b of [...this.batches, this.litter]) b.end()
  }

  /** 구역이 덮은 자리는 드물다. 8m 덩어리의 다섯 점을 먼저 보고, 하나라도 걸릴 때만 칸마다 묻는다 */
  private covered(blocks: Map<number, boolean>, i: number, j: number) {
    const key = ((i >> 2) + 4096) * 8192 + ((j >> 2) + 4096)
    let b = blocks.get(key)
    if (b === undefined) {
      const [x, z] = [(i >> 2) * 8, (j >> 2) * 8]
      b = [0, 1, 2, 3, 4].some((k) => (k === 4 ? this.taken(x + 4, z + 4) : this.taken(x + (k & 1) * 8, z + (k >> 1) * 8)))
      blocks.set(key, b)
    }
    return b && this.taken(i * CELL + 1, j * CELL + 1)
  }

  private plant(camera: PerspectiveCamera, m: Matrix4) {
    const eye = camera.position
    const view = new Frustum().setFromProjectionMatrix(m, camera.coordinateSystem, camera.reversedDepth)
    const reach = Math.max(...this.batches.map((b) => b.reach)) * turf.reach.value
    const s = new Sphere()
    const blocks = new Map<number, boolean>()
    const found: { x: number; z: number; d: number; c: Cell }[] = []
    for (let i = Math.floor((eye.x - reach) / CELL); i <= Math.floor((eye.x + reach) / CELL); i++)
      for (let j = Math.floor((eye.z - reach) / CELL); j <= Math.floor((eye.z + reach) / CELL); j++) {
        const [x, z] = [i * CELL, j * CELL]
        if (Math.hypot(x + 1 - eye.x, z + 1 - eye.z) > reach + CELL) continue
        const c = this.look(i, j)
        if (!c || (!c.planted && !(c.littered && Math.hypot(x + 1 - eye.x, z + 1 - eye.z) < LITTER_FAR + CELL))) continue
        s.center.set(x + 1, c.mid, z + 1)
        // 0.3m까지는 다시 고르지 않으므로 그만큼 넉넉히 본다
        s.radius = 2.1 + Math.abs(c.corners[0] - c.corners[3]) / 2 + Math.abs(c.corners[1] - c.corners[2]) / 2
        if (!view.intersectsSphere(s) || this.covered(blocks, i, j)) continue
        found.push({ x, z, d: Math.max(0, s.center.distanceTo(eye) - s.radius), c })
      }
    // 가까운 칸부터 그려야 뒤의 잎이 깊이에서 걸러진다
    found.sort((a, b) => a.d - b.d)
    for (const f of found) {
      const turn = ((f.x * 7 + f.z * 13) >> 1) & 3
      if (f.c.planted) for (const b of this.batches) if (f.d < b.reach * turf.reach.value) b.push(f.x, f.z, turn, f.c)
      if (f.c.littered && f.d < LITTER_FAR * turf.reach.value) this.litter.push(f.x, f.z, turn, f.c)
    }
  }
}
