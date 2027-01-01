import type { Scene } from 'three/webgpu'
import { loadBin, loadJson } from '../../../shared/lib/loader'

interface Zone {
  name: string
  center: [number, number]
  radius: number
  outline: [number, number][] | null
  on: boolean
  floor: Floor | null
}

/** 구역의 바닥 높이(1m 칸). scripts/web/zone_walk.py가 쓴 walk.bin */
interface Floor {
  x0: number
  y0: number
  nx: number
  ny: number
  z: Uint16Array
  free: Uint8Array
}

/**
 * 정밀한 거리(구역)가 켜져 있는 자리. 그 안에 세워 둔 차는 구역이 제 것을 그리므로 여기서는 뺀다.
 * 구역의 길바닥은 도시 타일의 길보다 많게는 30cm 높아, 달리는 차의 높이도 구역 바닥에 맞춘다.
 * 구역 기능을 import하지 않고, 장면에 붙은 묶음의 이름(zone-<이름>)만 본다.
 */
export class ZoneWatch {
  private zones: Zone[] = []
  private frame = 0

  async load() {
    this.zones = (await loadJson<Zone[]>('zones/index.json').catch(() => [])).map((z) => ({ ...z, outline: null, on: false, floor: null }))
    await Promise.all(
      this.zones.map(async (z) => {
        z.outline = (await loadJson<{ outline: [number, number][] }>(`zones/${z.name}/zone.json`).catch(() => null))?.outline ?? null
      }),
    )
  }

  /** 켜진 구역이 바뀌었으면 true */
  update(scene: Scene) {
    if (this.frame++ % 15) return false
    let changed = false
    for (const z of this.zones) {
      const on = scene.children.some((o) => o.visible && o.name === `zone-${z.name}`)
      if (on !== z.on) changed = true
      if (on && !z.floor && !this.asked.has(z.name)) void this.fetchFloor(z)
      z.on = on
    }
    return changed
  }

  private asked = new Set<string>()
  private async fetchFloor(z: Zone) {
    this.asked.add(z.name)
    const c = await loadBin(`zones/${z.name}/walk.bin`).catch(() => null)
    if (!c) return
    const [nx, ny] = c.head.size as [number, number]
    const [x0, y0] = c.head.origin as [number, number]
    z.floor = { x0, y0, nx, ny, z: c.data.z as Uint16Array, free: c.data.free as Uint8Array }
  }

  /** 켜진 구역이 있는지 */
  get any() {
    return this.zones.some((z) => z.on && z.floor)
  }

  /** 바닥 자료를 받는 중인지 */
  get busy() {
    return this.zones.some((z) => z.on && !z.floor && this.asked.has(z.name) && this.waiting(z.name))
  }

  private since = new Map<string, number>()
  /** 받지 못한 구역이 화면 확인을 영영 붙잡지 않게 5초까지만 기다린다 */
  private waiting(name: string) {
    const t = this.since.get(name) ?? performance.now()
    this.since.set(name, t)
    return performance.now() - t < 5000
  }

  /** 구역 안의 바닥 높이(m). 켜진 구역 밖이거나 디딜 바닥이 없으면 NaN */
  floor(x: number, z: number) {
    for (const q of this.zones) {
      if (!q.on || !q.floor) continue
      const f = q.floor
      const u = x - f.x0
      const v = -z - f.y0
      if (u < 0 || v < 0 || u >= f.nx - 1 || v >= f.ny - 1) continue
      const i = Math.floor(u)
      const j = Math.floor(v)
      const k = j * f.nx + i
      if (!(f.free[k] && f.free[k + 1] && f.free[k + f.nx] && f.free[k + f.nx + 1])) continue
      const a = u - i
      const b = v - j
      return ((f.z[k] * (1 - a) + f.z[k + 1] * a) * (1 - b) + (f.z[k + f.nx] * (1 - a) + f.z[k + f.nx + 1] * a) * b) / 100 - 20
    }
    return NaN
  }

  covers(x: number, z: number) {
    return this.zones.some((q) => q.on && q.outline && Math.hypot(x - q.center[0], -z - q.center[1]) < q.radius + 50 && inside(q.outline, x, -z))
  }
}

const inside = (p: [number, number][], x: number, y: number) => {
  let hit = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit
  return hit
}
