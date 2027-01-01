import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  Sphere,
  Vector3,
  type Material,
  type PerspectiveCamera,
} from 'three/webgpu'
import { attribute, cos, floor, normalLocal, positionGeometry, sin, transformNormalToView, varying, vec2, vec3, type N } from '../tsl/tsl'
import { movedPosition } from '../tsl/motion'

export interface ProtoLod {
  geometry: BufferGeometry
  /** 이 거리(m)까지 이 단계를 그린다 */
  until: number
  /** 이 단계가 그림자를 드리우는지 */
  cast?: boolean
  material?: Material
}

export interface Proto {
  name: string
  lods: ProtoLod[]
  /** 원형의 반지름(m). 배와 크레인처럼 12m를 넘는 것만 적으면 된다. 화면 가장자리에서 툭 사라지지 않게 한다 */
  radius?: number
}

/** 인스턴스 묶음(보통 타일 하나). 위치는 세계 좌표 */
export interface InstanceBlock {
  count: number
  proto: Uint16Array
  /** x, y, z, 세로축 회전(라디안) */
  pos: Float32Array
  /** 배율 x(동), y(위), z + 기울기(packTilt) */
  scale: Float32Array
  /** 색(제곱근 부호화) + 임의 값 */
  color: Uint8Array
}

interface Cell {
  x: number
  y: number
  z: number
  r: number
  /** 칸에 든 원형의 가장 큰 반지름 */
  bulk: number
  /** proto별 [시작, 끝) */
  runs: { proto: number; from: number; to: number }[]
  block: InstanceBlock
}

/** 기울기 두 개(1.5도 단위, -127~127)를 실수 하나에 담는다. */
export const packTilt = (x: number, z: number) => (x + 128) * 256 + (z + 128)
export const NO_TILT = packTilt(0, 0)

class Draw {
  readonly mesh: Mesh
  private cap = 0
  count = 0
  private geo = new InstancedBufferGeometry()
  private pos!: InstancedBufferAttribute
  private scale!: InstancedBufferAttribute
  private color!: InstancedBufferAttribute

  constructor(
    readonly lod: ProtoLod,
    material: Material,
    name: string,
  ) {
    this.geo.index = lod.geometry.index
    for (const [k, a] of Object.entries(lod.geometry.attributes)) this.geo.setAttribute(k, a as BufferAttribute)
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.reserve(64)
    this.mesh = new Mesh(this.geo, lod.material ?? material)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    this.mesh.castShadow = !!lod.cast
    this.mesh.matrixAutoUpdate = false
  }

  private reserve(n: number) {
    if (n <= this.cap) return
    this.cap = Math.ceil(n * 1.5)
    for (const a of [this.pos, this.scale, this.color]) a?.dispose()
    const make = (size: number, a: Float32Array | Uint8Array) => {
      const t = new InstancedBufferAttribute(a, size, a instanceof Uint8Array)
      t.setUsage(DynamicDrawUsage)
      return t
    }
    this.pos = make(4, new Float32Array(this.cap * 4))
    this.scale = make(4, new Float32Array(this.cap * 4))
    this.color = make(4, new Uint8Array(this.cap * 4))
    this.geo.setAttribute('iPos', this.pos)
    this.geo.setAttribute('iScale', this.scale)
    this.geo.setAttribute('iColor', this.color)
  }

  fill(parts: { block: InstanceBlock; from: number; to: number }[]) {
    let n = 0
    for (const p of parts) n += p.to - p.from
    this.reserve(n)
    let o = 0
    for (const { block, from, to } of parts) {
      ;(this.pos.array as Float32Array).set(block.pos.subarray(from * 4, to * 4), o * 4)
      ;(this.scale.array as Float32Array).set(block.scale.subarray(from * 4, to * 4), o * 4)
      ;(this.color.array as Uint8Array).set(block.color.subarray(from * 4, to * 4), o * 4)
      o += to - from
    }
    for (const a of [this.pos, this.scale, this.color]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, n * 4)
      a.needsUpdate = n > 0
    }
    this.count = n
    this.geo.instanceCount = n
    this.mesh.visible = n > 0
  }
}

/**
 * 같은 부품 수만 개를 부품·단계마다 그리기 한 번으로 그린다.
 * 묶음을 칸(기본 125m)으로 나눠 두고, 카메라가 움직이면 화면에 드는 칸만 모아 GPU 버퍼를 다시 채운다.
 */
export class InstanceField {
  readonly group = new Group()
  private cells = new Map<string, { list: Cell[]; bounds: Sphere }>()
  private draws: Draw[][]
  private lastEye = new Vector3(1e9, 0, 0)
  private lastDir = new Vector3()
  private dirty = true
  /** 거리 배율(품질) */
  distance = 1

  /** keepBehind = 화면 밖이라도 남기는 거리(m). 화면 밖 물체의 그림자가 화면에 들 수 있어서다. 그림자가 없으면 0 */
  constructor(
    private protos: Proto[],
    material: Material,
    private cell = 125,
    private keepBehind = 90,
  ) {
    this.draws = protos.map((p) => p.lods.map((l, i) => new Draw(l, material, `${p.name}/${i}`)))
    for (const d of this.draws.flat()) this.group.add(d.mesh)
  }

  get instances() {
    return this.draws.flat().reduce((n, d) => n + d.count, 0)
  }

  add(id: string, src: InstanceBlock) {
    // 칸과 부품 순으로 줄을 세워, 모을 때 이어진 구간을 통째로 복사한다
    const n = src.count
    const key = new Float64Array(n)
    const cx = new Int32Array(n)
    const cz = new Int32Array(n)
    for (let i = 0; i < n; i++) {
      cx[i] = Math.floor(src.pos[i * 4] / this.cell)
      cz[i] = Math.floor(src.pos[i * 4 + 2] / this.cell)
      key[i] = ((cx[i] + 2048) * 4096 + (cz[i] + 2048)) * 1024 + src.proto[i]
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => key[a] - key[b])
    const block: InstanceBlock = {
      count: n,
      proto: new Uint16Array(n),
      pos: new Float32Array(n * 4),
      scale: new Float32Array(n * 4),
      color: new Uint8Array(n * 4),
    }
    const out: Cell[] = []
    order.forEach((s, i) => {
      block.proto[i] = src.proto[s]
      block.pos.set(src.pos.subarray(s * 4, s * 4 + 4), i * 4)
      block.scale.set(src.scale.subarray(s * 4, s * 4 + 4), i * 4)
      block.color.set(src.color.subarray(s * 4, s * 4 + 4), i * 4)
      const at = Math.floor(key[s] / 1024)
      let c = out[out.length - 1]
      if (!c || (c as Cell & { at: number }).at !== at) {
        c = { x: (cx[s] + 0.5) * this.cell, y: 0, z: (cz[s] + 0.5) * this.cell, r: 0, bulk: 12, runs: [], block, at } as Cell & { at: number }
        ;(c as Cell & { lo: number; hi: number }).lo = 1e9
        ;(c as Cell & { lo: number; hi: number }).hi = -1e9
        out.push(c)
      }
      const b = c as Cell & { lo: number; hi: number }
      b.lo = Math.min(b.lo, src.pos[s * 4 + 1])
      b.hi = Math.max(b.hi, src.pos[s * 4 + 1])
      b.bulk = Math.max(b.bulk, this.protos[src.proto[s]].radius ?? 0)
      const run = c.runs[c.runs.length - 1]
      if (run && run.proto === src.proto[s]) run.to = i + 1
      else c.runs.push({ proto: src.proto[s], from: i, to: i + 1 })
    })
    for (const c of out as (Cell & { lo: number; hi: number })[]) {
      c.y = (c.lo + c.hi) / 2
      c.r = Math.hypot(this.cell * 0.71, (c.hi - c.lo) / 2) + 15
    }
    const box = new Box3()
    const p = new Vector3()
    for (const c of out)
      box.expandByPoint(p.set(c.x - c.r - c.bulk, c.y - c.r, c.z - c.r - c.bulk)).expandByPoint(p.set(c.x + c.r + c.bulk, c.y + c.r, c.z + c.r + c.bulk))
    this.cells.set(id, { list: out, bounds: box.getBoundingSphere(new Sphere()) })
    this.dirty = true
  }

  remove(id: string) {
    if (this.cells.delete(id)) this.dirty = true
  }

  /** 단계의 거리(protos의 until, distance)를 바꾼 뒤에 부른다. 카메라가 멈춰 있어도 다시 고른다 */
  refresh() {
    this.dirty = true
  }

  update(camera: PerspectiveCamera) {
    const eye = camera.getWorldPosition(new Vector3())
    const dir = camera.getWorldDirection(new Vector3())
    if (!this.dirty && eye.distanceTo(this.lastEye) < 6 && dir.dot(this.lastDir) > 0.9985) return
    this.lastEye.copy(eye)
    this.lastDir.copy(dir)
    this.dirty = false
    const fr = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    const want = this.draws.map((d) => d.map(() => [] as { block: InstanceBlock; from: number; to: number }[]))
    const s = new Sphere()
    const reach = Math.max(0, ...this.protos.flatMap((p) => p.lods.map((l) => l.until))) * this.distance
    for (const { list, bounds } of this.cells.values()) {
      // 칸은 도시 전체에 수만 개다. 묶음(타일)째로 멀거나 화면 밖이면 칸을 하나씩 보지 않는다
      const near = bounds.distanceToPoint(eye)
      if (near > reach || (near > this.keepBehind * this.distance && !fr.intersectsSphere(bounds))) continue
      for (const c of list) {
        const d = Math.max(0, Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z) - c.r * 0.6) / this.distance
        s.center.set(c.x, c.y, c.z)
        s.radius = c.r + c.bulk
        if (d > this.keepBehind && !fr.intersectsSphere(s)) continue
        for (const r of c.runs) {
          const lods = this.protos[r.proto].lods
          const k = lods.findIndex((l) => d < l.until)
          if (k >= 0) want[r.proto][k].push({ block: c.block, from: r.from, to: r.to })
        }
      }
    }
    this.draws.forEach((d, p) => d.forEach((q, k) => q.fill(want[p][k])))
  }
}

/** 인스턴스 속성으로 정점을 옮기는 노드들. 재질의 positionNode와 normalNode에 넣는다. */
export const instanceTransform = () => {
  const ip = attribute('iPos', 'vec4')
  const is = attribute('iScale', 'vec4')
  const tz = is.w
    .mod(256)
    .sub(128)
    .mul((1.5 * Math.PI) / 180)
  const tx = floor(is.w.div(256))
    .sub(128)
    .mul((1.5 * Math.PI) / 180)
  const turn = (v: N): N => {
    // 먼저 x축, 그다음 z축으로 기울이고 세로축으로 돌린다(Blender XYZ 오일러와 같은 차례)
    const a = vec3(v.x, v.y.mul(cos(tx)).add(v.z.mul(sin(tx))), v.z.mul(cos(tx)).sub(v.y.mul(sin(tx))))
    const t = vec3(a.x.mul(cos(tz)).add(a.y.mul(sin(tz))), a.y.mul(cos(tz)).sub(a.x.mul(sin(tz))), a.z)
    return vec3(t.x.mul(cos(ip.w)).add(t.z.mul(sin(ip.w))), t.y, t.z.mul(cos(ip.w)).sub(t.x.mul(sin(ip.w))))
  }
  const color = attribute('iColor', 'vec4')
  return {
    position: movedPosition(turn(positionGeometry.mul(is.xyz)).add(ip.xyz)),
    normal: transformNormalToView(varying(turn(normalLocal.div(is.xyz.max(1e-3)))).normalize()),
    /** 인스턴스 색(선형) */
    color: varying(color.rgb.mul(color.rgb)),
    /** 인스턴스마다 다른 0~1 값 */
    random: varying(vec2(ip.x, ip.z).dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract()).setInterpolation('flat'),
  }
}
