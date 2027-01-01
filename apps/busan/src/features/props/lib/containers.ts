import { Box3, BufferAttribute, BufferGeometry, Frustum, Group, Matrix4, Mesh, Sphere, Vector3, type Material, type PerspectiveCamera } from 'three/webgpu'
import { blocksClearing, type Clearing } from '../../../shared/lib/feature'
import type { Container } from '../../../shared/lib/container'
import { cover } from '../../../shared/scene/cover-test'
import { warmUp } from '../../../shared/scene/warm-up'

const CHUNK = 500
const BLOCKING = 'blocking'
/** 이 거리 안의 묶음만 실시간 그림자를 드리운다(sun-shadow.ts가 700m까지 그린다) */
const CAST = 750

/** 이만큼(ms) 화면에 들지 않았거나 가려져 있던 묶음은 버린다. 다시 들면 몇 ms 만에 새로 만든다 */
const PARK = 12_000

interface Yard {
  key: string
  ids: number[]
  sphere: Sphere
  mesh?: Mesh
  /** 셰이더와 정점을 올리는 중 */
  warming?: boolean
  seen: number
}

const bits = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1) + ((m >> 4) & 1)

/**
 * 컨테이너 7만 5천 개. 움직이지 않고 수 km 밖에서도 보여야 해서 인스턴스 버퍼를 매번 다시 채우지 않고,
 * 이웃에 막히지 않은 면만 500m 묶음으로 올려 둔다. 묶음은 화면에 들 때 만들고(정점 24MB) 오래 보이지 않으면 버린다.
 */
export class ContainerYards {
  readonly group = new Group()
  faces = 0
  private yards: Yard[] = []
  private make: (y: Yard) => Mesh
  private frustum = new Frustum()

  constructor(
    harbor: Container,
    private material: Material,
    clearings: Clearing[],
  ) {
    this.group.name = 'containers'
    const pos = harbor.data.c_pos as Float32Array
    const box = harbor.data.c_box as Float32Array
    const col = harbor.data.c_col as Uint8Array
    // 면 자료는 컨테이너 차례, 그 안에서 비트 차례로 이어져 있다
    const first = new Uint32Array(col.length / 4)
    for (let i = 1; i < first.length; i++) first[i] = first[i - 1] + bits(col[i * 4 - 1])
    const light = { sky: harbor.data.f_sky as Uint8Array, sun: harbor.data.f_sun as Uint8Array, first }
    const chunks = new Map<string, number[]>()
    for (let i = 0; i < pos.length / 3; i++) {
      // 화각을 막는 것은 따로 묶어 그 자리에 서 있는 동안만 감춘다
      const key = `${Math.floor(pos[i * 3] / CHUNK)},${Math.floor(pos[i * 3 + 2] / CHUNK)}${blocksClearing(clearings, pos[i * 3], pos[i * 3 + 2], 6) ? `,${BLOCKING}` : ''}`
      const list = chunks.get(key)
      if (list) list.push(i)
      else chunks.set(key, [i])
    }
    for (const [key, ids] of chunks) {
      const b = new Box3()
      const p = new Vector3()
      for (const i of ids) {
        const reach = Math.hypot(box[i * 4], box[i * 4 + 2])
        const [x, y, z] = pos.subarray(i * 3, i * 3 + 3)
        b.expandByPoint(p.set(x - reach, y, z - reach)).expandByPoint(p.set(x + reach, y + box[i * 4 + 1], z + reach))
        this.faces += bits(col[i * 4 + 3])
      }
      cover.watch(`yard ${key}`, b)
      this.yards.push({ key, ids, sphere: b.getBoundingSphere(new Sphere()), seen: 0 })
    }
    this.make = (y) => this.build(y.key, y.ids, pos, box, col, light)
  }

  private build(
    key: string,
    ids: number[],
    pos: Float32Array,
    box: Float32Array,
    col: Uint8Array,
    light: { sky: Uint8Array; sun: Uint8Array; first: Uint32Array },
  ) {
    let quads = 0
    for (const i of ids) quads += bits(col[i * 4 + 3])
    const [cx, cz] = key.split(',').map((k) => (Number(k) + 0.5) * CHUNK)
    const P = new Float32Array(quads * 12)
    const N = new Int8Array(quads * 16)
    const C = new Uint8Array(quads * 16)
    const U = new Uint16Array(quads * 16)
    const L = new Uint8Array(quads * 16)
    const I = new Uint32Array(quads * 6)
    let q = 0
    let lo = 1e9
    let hi = -1e9
    for (const i of ids) {
      const [x, y, z] = [pos[i * 3] - cx, pos[i * 3 + 1], pos[i * 3 + 2] - cz]
      const [hl, h, hw, rot] = box.subarray(i * 4, i * 4 + 4)
      const c = Math.cos(rot)
      const s = Math.sin(rot)
      lo = Math.min(lo, y)
      hi = Math.max(hi, y + h)
      let face = light.first[i]
      for (let b = 0; b < 5; b++) {
        if (!((col[i * 4 + 3] >> b) & 1)) continue
        const end = b < 2
        const sign = b % 2 ? -1 : 1
        // 길이 방향 e = (c, 0, -s), 폭 방향 f = (-s, 0, -c)
        const n = b === 4 ? [0, 1, 0] : end ? [c * sign, 0, -s * sign] : [-s * sign, 0, -c * sign]
        const w = end ? hw : hl
        const r = b === 4 ? [c, 0, -s] : [n[2], 0, -n[0]]
        const up = b === 4 ? [-s, 0, -c] : [0, 1, 0]
        const reach = b === 4 ? 0 : end ? hl : hw
        const o = b === 4 ? [x, y + h, z] : [x + n[0] * reach, y, z + n[2] * reach]
        for (let k = 0; k < 4; k++) {
          const a = k === 1 || k === 2 ? 1 : -1
          const t = b === 4 ? (k > 1 ? hw : -hw) : k > 1 ? h : 0
          const v = q * 4 + k
          for (let d = 0; d < 3; d++) {
            P[v * 3 + d] = o[d] + r[d] * a * w + up[d] * t
            N[v * 4 + d] = Math.round(n[d] * 127)
            C[v * 4 + d] = col[i * 4 + d]
          }
          C[v * 4 + 3] = b === 4 ? 2 : end ? 1 : 0
          const high = b === 4 ? hw * 2 : h
          L[v * 4] = light.sky[face * 4 + k]
          L[v * 4 + 1] = light.sun[face * 4 + k]
          U.set([a > 0 ? w * 200 : 0, k > 1 ? high * 100 : 0, w * 200, high * 100], v * 4)
        }
        I.set(
          [0, 1, 2, 0, 2, 3].map((k) => q * 4 + k),
          q * 6,
        )
        q++
        face++
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(P, 3))
    g.setAttribute('normal', new BufferAttribute(N, 4, true))
    g.setAttribute('col', new BufferAttribute(C, 4, true))
    g.setAttribute('panel', new BufferAttribute(U, 4, true))
    g.setAttribute('light', new BufferAttribute(L, 4, true))
    g.setIndex(new BufferAttribute(quads * 4 > 65535 ? I : Uint16Array.from(I), 1))
    g.boundingSphere = new Sphere(new Vector3(0, (lo + hi) / 2, 0), Math.hypot(CHUNK * 0.71 + 8, (hi - lo) / 2))
    const m = new Mesh(g, this.material)
    m.name = `containers ${key}`
    m.position.set(cx, 0, cz)
    m.matrixAutoUpdate = false
    m.updateMatrix()
    m.receiveShadow = true
    return m
  }

  update(eye: Vector3, open: boolean, camera: PerspectiveCamera, now = performance.now()) {
    const matrix = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth)
    let made = false
    for (const y of this.yards) {
      const d = Math.hypot(y.sphere.center.x - eye.x, eye.y, y.sphere.center.z - eye.z)
      const cast = d < CAST + CHUNK * 0.7
      const covered = !cast && cover.hidden(`yard ${y.key}`)
      // 화면 밖이라도 가까운 것은 화면 안에 그림자를 드리운다
      const wanted = !covered && (cast || this.frustum.intersectsSphere(y.sphere))
      if (wanted) y.seen = now
      // 한 묶음을 만드는 데 몇 ms가 들어 한 프레임에 하나씩 만든다
      if (wanted && !y.mesh && !made) {
        this.group.add((y.mesh = this.make(y)))
        made = y.warming = true
        void warmUp([y.mesh]).then((reveal) => {
          reveal()
          y.warming = false
        })
      }
      if (!y.mesh || y.warming) continue
      if (!wanted && now - y.seen > PARK) {
        this.group.remove(y.mesh)
        y.mesh.geometry.dispose()
        y.mesh.dispatchEvent({ type: 'dispose' } as never)
        y.mesh = undefined
        continue
      }
      y.mesh.visible = !covered && !(open && y.key.endsWith(BLOCKING))
      y.mesh.castShadow = cast
    }
  }
}
