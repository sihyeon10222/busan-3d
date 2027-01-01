import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Sphere, type Material, type Texture } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import type { Pace } from '../../../shared/lib/pace'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { regionOf } from './blocks'
import { CELL, type NearCells } from './near-cells'
import { createBlobs, createCarMaterial, createLeafMaterial, createPropMaterial } from './prop-materials'
import { dress } from './wardrobe'
import type { ZoneLight } from './zone-light'

type Class = 'prop' | 'car' | 'leaf'

interface Kit {
  name: string
  cls: Class | 'person'
  lods: { group: number; tris: number; until: number }[]
  cast: number
  /** 사람마다 바지와 머리, 살빛을 다르게 입히는지 */
  vary?: boolean
}

/** 원형 한 단계가 쓰는 정점의 번호와, 그 안에서 다시 매긴 색인 */
interface Shape {
  from: Uint32Array
  index: Uint32Array
}

const CLASSES: Class[] = ['prop', 'car', 'leaf']

/**
 * 가로수, 세운 차, 사람, 거리 가구.
 * 원형이 아흔 가지라 인스턴싱으로 그리면 단계와 그림자까지 그리기가 6백 번을 넘는다. 모두 서 있는 것이므로
 * 가까운 칸은 자세한 단계를, 나머지는 구역 전체의 거친 단계를 세계 좌표의 메시 하나로 합쳐 그린다.
 */
export class ZoneProps {
  readonly group = new Group()
  readonly posts: { x: number; z: number; r: number }[] = []
  /** 부품이 있는 가까운 칸 "x_y" -> 인스턴스 번호 */
  readonly cells = new Map<string, number[]>()
  private protos: Kit[]
  private groups: { start: number; count: number }[]
  private far: Record<Class, Material>
  private near: Record<Class, Material>
  private shapes = new Map<number, Shape>()
  /** 구역 전체의 거친 단계를 묶는 큰 칸 -> 인스턴스 번호 */
  private regions = new Map<string, number[]>()

  /** lanes: 차로에 멈춰 선 차도 그릴지. 교통 기능이 차를 움직이면 겹치므로 뺀다 */
  constructor(
    private c: Container,
    center: [number, number],
    map: Texture,
    width: number,
    light: ZoneLight,
    private mask: NearCells,
    lanes: boolean,
  ) {
    const [cars, size] = c.head.cars as number[]
    this.protos = c.head.protos as Kit[]
    this.groups = c.head.m_groups as { start: number; count: number }[]
    const make = (m: NearCells | null): Record<Class, Material> => ({
      prop: createPropMaterial(light, m),
      car: createCarMaterial(carMasks, cars, light, m),
      leaf: createLeafMaterial(map, width, light, m),
    })
    const carMasks = light.own(dropPixels(createCarMaterial.masks(c.data.cars as Uint8Array, cars, size)))
    this.near = make(null)
    this.far = make(mask)
    const pos = c.data.i_pos as Float32Array
    const lane = c.data.i_lane as Uint8Array
    for (let i = 0; i < pos.length / 4; i++) {
      if (lane[i] && !lanes) continue
      const push = (m: Map<string, number[]>, k: string) => (m.get(k) ?? m.set(k, []).get(k)!).push(i)
      push(this.cells, `${Math.floor(pos[i * 4] / CELL)}_${Math.floor(-pos[i * 4 + 2] / CELL)}`)
      push(this.regions, regionOf(pos[i * 4], -pos[i * 4 + 2], center))
    }
    this.group.add(createBlobs(c.data.blob as Float32Array, lanes))
    const p = c.data.posts as Float32Array
    for (let i = 0; i < p.length; i += 3) this.posts.push({ x: p[i], z: p[i + 1], r: p[i + 2] })
  }

  /** 멀리서도 늘 그리는 거친 단계를 만든다. 처음 한 번만 부른다 */
  async spread(pace: Pace) {
    // 가까이에서만 그리는 것뿐인 칸은 메시가 없다. 빈 목록을 한꺼번에 add하면 three가 오류를 적는다
    for (const list of this.regions.values()) for (const m of await this.build(list, 'far', pace)) this.group.add(m)
    this.regions.clear()
  }

  /** level 0 = 바로 곁, 1 = 그 둘레 */
  async cell(x: number, y: number, level: 0 | 1, pace: Pace): Promise<Mesh[]> {
    const list = this.cells.get(`${x}_${y}`)
    return list ? this.build(list, level, pace) : []
  }

  /** 정점을 다시 세는 일은 원형 단계마다 한 번만 한다. 걸으며 칸을 만들 때마다 하면 화면이 멈칫한다 */
  private shape(group: number): Shape {
    let q = this.shapes.get(group)
    if (q) return q
    const { start, count } = this.groups[group]
    const idx = (this.c.data.m_idx as Uint32Array).subarray(start, start + count)
    const at = new Map<number, number>()
    const index = new Uint32Array(count)
    for (let e = 0; e < count; e++) {
      let k = at.get(idx[e])
      if (k === undefined) at.set(idx[e], (k = at.size))
      index[e] = k
    }
    q = { from: Uint32Array.from(at.keys()), index }
    this.shapes.set(group, q)
    return q
  }

  /** 인스턴스들을 세계 좌표로 옮겨 재질 셋의 메시로 만든다. 물건 하나를 옮길 때마다 pace를 보고 쉰다. */
  private async build(list: number[], level: 0 | 1 | 'far', pace: Pace): Promise<Mesh[]> {
    const detailed = level !== 'far'
    const d = this.c.data
    const [ip, is, ic, proto] = [d.i_pos, d.i_scale, d.i_col, d.i_proto] as [Float32Array, Float32Array, Uint8Array, Uint16Array]
    const [vp, vn, vu, vc, va] = [d.m_pos, d.m_nrm, d.m_uv, d.m_col, d.m_par] as [Float32Array, Int8Array, Uint16Array, Uint8Array, Uint8Array]
    const out: Mesh[] = []
    for (const cls of CLASSES) {
      const parts: { i: number; q: Shape; vary: boolean }[] = []
      let nv = 0
      let ni = 0
      for (const i of list) {
        const k = this.protos[proto[i]]
        if ((k.cls === 'person' ? 'prop' : k.cls) !== cls) continue
        const l = level === 'far' ? k.lods.length - 1 : Math.min(level, k.lods.length - 1)
        // 멀리서 보이지 않을 작은 것은 거친 단계에서 뺀다
        if (!detailed && k.lods[l].until < 150) continue
        if (pace.spent) await pace.rest()
        const q = this.shape(k.lods[l].group)
        parts.push({ i, q, vary: !!k.vary })
        nv += q.from.length
        ni += q.index.length
      }
      if (!parts.length) continue
      const position = new Float32Array(nv * 3)
      const normal = new Int8Array(nv * 4)
      const uv = cls === 'prop' ? null : new Uint16Array(nv * 2)
      const col = new Uint8Array(nv * 4)
      const par = new Uint8Array(nv * 4)
      const cell = detailed ? null : new Uint8Array(nv * 4)
      const index = new Uint32Array(ni)
      const [ox, oz] = [ip[list[0] * 4], ip[list[0] * 4 + 2]]
      const box = new Box3()
      const [lo, hi] = [box.min, box.max]
      let n = 0
      let t = 0
      for (const { i, q, vary } of parts) {
        if (pace.spent) await pace.rest()
        const [px, py, pz, yaw] = [ip[i * 4], ip[i * 4 + 1], ip[i * 4 + 2], ip[i * 4 + 3]]
        const [sx, sy, sz, w] = [is[i * 4], is[i * 4 + 1], is[i * 4 + 2], is[i * 4 + 3]]
        const tz = (((w % 256) - 128) * 1.5 * Math.PI) / 180
        const tx = ((Math.floor(w / 256) - 128) * 1.5 * Math.PI) / 180
        const [ca, sa, cz, sinz, cx, sinx] = [Math.cos(yaw), Math.sin(yaw), Math.cos(tz), Math.sin(tz), Math.cos(tx), Math.sin(tx)]
        // 먼저 x축, 그다음 z축으로 기울이고 세로축으로 돌리는 행렬
        const [m00, m01, m02] = [cz * ca, sinz * cx * ca - sinx * sa, sinz * sinx * ca + cx * sa]
        const [m10, m11, m12] = [-sinz, cx * cz, sinx * cz]
        const [m20, m21, m22] = [-cz * sa, -sinz * cx * sa - sinx * ca, -sinz * sinx * sa + cx * ca]
        const [r, g, b] = [ic[i * 4] / 255, ic[i * 4 + 1] / 255, ic[i * 4 + 2] / 255]
        const random = (i * 97) & 255
        const own = cls === 'car' ? ic[i * 4 + 3] : -1
        const cellX = Math.floor(px / CELL) - this.mask.x0
        const cellY = Math.floor(-pz / CELL) - this.mask.y0
        const first = n
        for (let e = 0; e < q.from.length; e++, n++) {
          const s = q.from[e]
          const [ax, ay, az] = [vp[s * 3] * sx, vp[s * 3 + 1] * sy, vp[s * 3 + 2] * sz]
          const x = ax * m00 + ay * m01 + az * m02 + px - ox
          const y = ax * m10 + ay * m11 + az * m12 + py
          const z = ax * m20 + ay * m21 + az * m22 + pz - oz
          if (x < lo.x) lo.x = x
          if (y < lo.y) lo.y = y
          if (z < lo.z) lo.z = z
          if (x > hi.x) hi.x = x
          if (y > hi.y) hi.y = y
          if (z > hi.z) hi.z = z
          position[n * 3] = x
          position[n * 3 + 1] = y
          position[n * 3 + 2] = z
          const [nx, ny, nz] = [vn[s * 4], vn[s * 4 + 1], vn[s * 4 + 2]]
          normal[n * 4] = nx * m00 + ny * m01 + nz * m02
          normal[n * 4 + 1] = nx * m10 + ny * m11 + nz * m12
          normal[n * 4 + 2] = nx * m20 + ny * m21 + nz * m22
          normal[n * 4 + 3] = vn[s * 4 + 3]
          if (uv) {
            uv[n * 2] = vu[s * 2]
            uv[n * 2 + 1] = vu[s * 2 + 1]
          }
          // 인스턴스 색을 미리 곱한다(제곱근 부호화끼리 곱하면 선형 곱과 같다). a에는 물건마다 다른 난수
          const m = vc[s * 4 + 3] / 255
          col[n * 4] = vc[s * 4] * (1 - m + m * r)
          col[n * 4 + 1] = vc[s * 4 + 1] * (1 - m + m * g)
          col[n * 4 + 2] = vc[s * 4 + 2] * (1 - m + m * b)
          col[n * 4 + 3] = random
          par[n * 4] = va[s * 4]
          par[n * 4 + 1] = va[s * 4 + 1]
          par[n * 4 + 2] = va[s * 4 + 2]
          par[n * 4 + 3] = own < 0 ? va[s * 4 + 3] : own
          if (vary) dress(col, n, i, vn[s * 4 + 3], m, vp[s * 3 + 1])
          if (cell) {
            cell[n * 4] = cellX
            cell[n * 4 + 1] = cellY
          }
        }
        for (let e = 0; e < q.index.length; e++) index[t++] = first + q.index[e]
      }
      const geo = new BufferGeometry()
      const nrm = new BufferAttribute(normal, 4, true)
      geo.setAttribute('position', new BufferAttribute(position, 3))
      geo.setAttribute('normal', nrm)
      geo.setAttribute('surface', nrm)
      if (uv) geo.setAttribute('uv', new BufferAttribute(uv, 2, true))
      geo.setAttribute('col', new BufferAttribute(col, 4, true))
      geo.setAttribute('par', new BufferAttribute(par, 4, true))
      if (cell) geo.setAttribute('cell', new BufferAttribute(cell, 4, true))
      geo.setIndex(new BufferAttribute(index, 1))
      geo.boundingBox = box
      geo.boundingSphere = box.getBoundingSphere(new Sphere())
      const m = new Mesh(geo, (detailed ? this.near : this.far)[cls])
      m.name = `zone-${cls}-${detailed ? 'near' : 'far'}`
      m.position.set(ox, 0, oz)
      m.matrixAutoUpdate = false
      m.updateMatrix()
      // 그림자는 세 단계(cascade)마다 다시 그려 삼각형이 세 배로 든다. 거친 단계 하나가 가까운 칸의 몫까지 드리운다.
      // 차는 밑의 짙은 그늘(createBlobs)로 대신한다
      m.castShadow = !detailed && cls !== 'car'
      m.receiveShadow = true
      out.push(m)
    }
    return out
  }
}
