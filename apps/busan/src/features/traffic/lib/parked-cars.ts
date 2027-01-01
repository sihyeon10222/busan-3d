import type { Vector3 } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { NO_TILT, packTilt, type InstanceBlock, type InstanceField } from '../../../shared/scene/instance-field'
import type { Pose } from './vehicle-fleet'
import { clampTilt, parkable, parkedTilt } from './tilt'
import { COLORS } from './vehicle-colors'

/** scripts/web/webfmt.py의 위치 양자화 */
const STEP = 0.02
const BASE = [-150, -60, -1160]
/** 가까운 차를 찾는 칸의 크기(m) */
const CELL = 40

/** 세워 둔 차 자료의 종류 번호(scripts/tiles/kinds.py의 car에서 _brake를 뺀 순서)마다 쓸 원형들 */
const VARIANTS = [['sedan2', 'sedan3'], ['suv2', 'suv3'], ['taxi2'], ['van2'], ['bus2'], ['truck_1t'], ['truck_5t'], ['tractor_container'], ['hatch2']]

export interface Near {
  /** 카메라에 닿아 감춘 몫(0~1) */
  hide: number
  now: Float32Array
  pitch: number
  kind: number
  color: Float32Array
}

/** 자리마다 늘 같은 난수(0~1) */
const roll = (x: number, z: number) => {
  const q = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453
  return q - Math.floor(q)
}

/**
 * 세워 둔 차. 먼 것은 타일째 올려 둔 인스턴스로, 가까운 것은 흐르는 차와 같은 묶음에 매 프레임 넣는다.
 * 공용 인스턴스 묶음은 칸(125m)마다 단계를 고르므로, 그것만으로는 자세한 단계가 칸째 켜져 눈에 띄게 바뀐다.
 */
export class ParkedCars {
  private tiles = new Map<string, Container>()
  private stale: string[] = []
  private cells = new Map<string, { x: number; z: number; tile: string; cars: Near[] }[]>()
  private pose: Pose = { now: new Float32Array(4), old: new Float32Array(4), pitch: 0, roll: 0, steer: 0, alpha: 1, brake: false, parked: true }

  constructor(
    readonly field: InstanceField,
    private names: string[],
    private paint: Float32Array[],
    private blocked: (x: number, y: number, z: number) => boolean,
  ) {}

  add(id: string, c: Container) {
    this.remove(id)
    this.tiles.set(id, c)
    const p = c.data.p_pos as Uint16Array
    const r = c.data.p_rs as Uint16Array
    const col = c.data.p_col as Uint8Array
    const [x0, y0] = c.head.origin as [number, number]
    const list: { at: number[]; pitch: number; kind: number; color: Float32Array }[] = []
    for (let i = 0; i < p.length / 4; i++) {
      const x = p[i * 4] * STEP + BASE[0] + x0
      const y = p[i * 4 + 1] * STEP + BASE[1]
      const z = p[i * 4 + 2] * STEP + BASE[2] - y0
      const pitch = parkedTilt(r[i * 2 + 1])
      if (!parkable(pitch) || this.blocked(x, y, z)) continue
      const q = roll(x, z)
      const variants = VARIANTS[p[i * 4 + 3]]
      const kind = this.names.indexOf(variants[Math.floor(q * variants.length)])
      if (kind < 0) continue
      const name = this.names[kind]
      // 택시와 버스는 원본 거리의 색을, 자가용은 항공 원본이 정한 색을 따른다
      const t = Math.floor(roll(z, x) * COLORS) * 3
      const color = /^(taxi|bus)/.test(name) ? this.paint[kind].slice(t, t + 3) : Float32Array.from(col.subarray(i * 4, i * 4 + 3), (v) => (v / 255) ** 2)
      list.push({ at: [x, y, z, (r[i * 2] / 65535) * 2 * Math.PI], pitch: clampTilt(pitch), kind, color })
    }
    const b: InstanceBlock = {
      count: list.length,
      proto: Uint16Array.from(list, (q) => q.kind),
      pos: Float32Array.from(list.flatMap((q) => q.at)),
      scale: new Float32Array(list.length * 4).fill(1),
      color: Uint8Array.from(list.flatMap((q) => [...Array.from(q.color, (v) => Math.round(Math.sqrt(Math.min(1, v)) * 255)), 0])),
    }
    const cells = new Map<string, { x: number; z: number; tile: string; cars: Near[] }>()
    list.forEach((q, i) => {
      b.scale[i * 4 + 3] = q.pitch ? packTilt(0, Math.round((q.pitch * 180) / Math.PI / -1.5)) : NO_TILT
      const cx = Math.floor(q.at[0] / CELL)
      const cz = Math.floor(q.at[2] / CELL)
      const key = `${cx}_${cz}`
      if (!cells.has(key)) cells.set(key, { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL, tile: id, cars: [] })
      cells.get(key)!.cars.push({ hide: 0, now: Float32Array.from(q.at), pitch: q.pitch, kind: q.kind, color: q.color })
    })
    this.field.add(id, b)
    for (const [k, v] of cells) this.cells.set(k, [...(this.cells.get(k) ?? []), v])
  }

  remove(id: string) {
    if (!this.tiles.delete(id)) return
    this.field.remove(id)
    for (const [k, list] of this.cells) {
      const left = list.filter((c) => c.tile !== id)
      if (left.length === list.length) continue
      if (left.length) this.cells.set(k, left)
      else this.cells.delete(k)
    }
  }

  /** 막힌 자리가 바뀌었을 때(구역이 켜지고 꺼질 때) 다시 깐다. 한 프레임에 하면 멈칫하므로 step이 나눠서 한다. */
  refresh() {
    this.stale = [...this.tiles.keys()]
  }

  /** 매 프레임 부른다. 한 프레임에 타일 하나씩 다시 깐다 */
  step() {
    const id = this.stale.shift()
    const c = id && this.tiles.get(id)
    if (c) this.add(id, c)
  }

  /** 카메라에서 reach(m) 안의 차마다 부른다. d = 카메라까지의 거리 */
  near(eye: Vector3, reach: number, draw: (car: Near, pose: Pose, d: number) => void) {
    const n = Math.ceil(reach / CELL)
    const cx = Math.floor(eye.x / CELL)
    const cz = Math.floor(eye.z / CELL)
    if (eye.y > 600) return
    for (let i = cx - n; i <= cx + n; i++) {
      for (let j = cz - n; j <= cz + n; j++) {
        const list = this.cells.get(`${i}_${j}`)
        if (!list) continue
        for (const cell of list) {
          for (const q of cell.cars) {
            const d = Math.hypot(q.now[0] - eye.x, q.now[1] - eye.y, q.now[2] - eye.z)
            if (d >= reach) continue
            this.pose.now = this.pose.old = q.now
            this.pose.pitch = q.pitch
            draw(q, this.pose, d)
          }
        }
      }
    }
  }
}
