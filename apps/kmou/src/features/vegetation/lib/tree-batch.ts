import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Sphere,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type Material,
} from 'three/webgpu'
import type { TreeParts } from './tree-assets'
import type { TreeList } from './tree-list'

/** 원형 하나를 한 단계에서 그리는 묶음. 잎과 줄기가 같은 인스턴스를 나눠 쓴다(줄기는 잎 메시의 자식이다) */
export class TreeBatch {
  readonly mesh: Mesh
  private geo: InstancedBufferGeometry[]
  private cap = 0
  private pos!: InstancedBufferAttribute
  private scale!: InstancedBufferAttribute
  private color!: InstancedBufferAttribute
  count = 0

  constructor(name: string, parts: TreeParts, leaves: Material, bark: Material, cast: boolean) {
    const copy = (from: BufferGeometry) => {
      const g = new InstancedBufferGeometry()
      g.index = from.index
      for (const [k, a] of Object.entries(from.attributes)) g.setAttribute(k, a as BufferAttribute)
      g.boundingSphere = new Sphere(new Vector3(), 1e9)
      // 처음 채우기 전에 그려지면 인스턴스 수가 정해지지 않아(무한대) 그리기가 실패한다
      g.instanceCount = 0
      return g
    }
    this.geo = [copy(parts.leaf), copy(parts.wood)]
    this.reserve(16)
    const make = (g: InstancedBufferGeometry, m: Material, n: string) => {
      const o = new Mesh(g, m)
      o.name = n
      o.frustumCulled = false
      o.receiveShadow = true
      o.castShadow = cast
      o.matrixAutoUpdate = false
      return o
    }
    this.mesh = make(this.geo[0], leaves, name)
    this.mesh.add(make(this.geo[1], bark, `${name}/wood`))
    this.mesh.visible = false
  }

  private reserve(n: number) {
    if (n <= this.cap) return
    this.cap = Math.ceil(n * 1.5)
    for (const a of [this.pos, this.scale, this.color]) a?.dispose()
    const make = (a: Float32Array | Uint8Array) => {
      const t = new InstancedBufferAttribute(a, 4, a instanceof Uint8Array)
      t.setUsage(DynamicDrawUsage)
      return t
    }
    this.pos = make(new Float32Array(this.cap * 4))
    this.scale = make(new Float32Array(this.cap * 4))
    this.color = make(new Uint8Array(this.cap * 4))
    for (const g of this.geo) {
      g.setAttribute('iPos', this.pos)
      g.setAttribute('iScale', this.scale)
      g.setAttribute('iColor', this.color)
    }
  }

  /** list의 pick번째 나무들로 채운다 */
  fill(list: TreeList, pick: number[]) {
    const n = pick.length
    if (!n && !this.count) return
    this.reserve(n)
    const [p, s, c] = [this.pos.array as Float32Array, this.scale.array as Float32Array, this.color.array as Uint8Array]
    for (let i = 0; i < n; i++)
      for (let k = 0, a = i * 4, b = pick[i] * 4; k < 4; k++, a++, b++) {
        p[a] = list.pos[b]
        s[a] = list.scale[b]
        c[a] = list.color[b]
      }
    for (const a of [this.pos, this.scale, this.color]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, n * 4)
      a.needsUpdate = n > 0
    }
    this.count = n
    for (const g of this.geo) g.instanceCount = n
    this.mesh.visible = n > 0
  }
}
