import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshPhysicalNodeMaterial,
  Sphere,
  Vector3,
} from 'three/webgpu'
import { applyCityLight } from '../../city'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  attribute,
  cos,
  float,
  mix,
  normalLocal,
  normalize,
  positionGeometry,
  select,
  sin,
  transformNormalToView,
  varying,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'

/** x, y, z, 방위 / 이전 x, y, z, 방위 / 색 + 기울기 */
const turn = (v: N, yaw: N, pitch: N): N => {
  const x = v.x.mul(cos(pitch)).sub(v.y.mul(sin(pitch)))
  const y = v.x.mul(sin(pitch)).add(v.y.mul(cos(pitch)))
  return vec3(x.mul(cos(yaw)).add(v.z.mul(sin(yaw))), y, v.z.mul(cos(yaw)).sub(x.mul(sin(yaw))))
}

/** 배의 재질. 정점 색의 네 번째 값이 쓰임(선체색, 등)을 정한다. */
export const createShipMaterial = () => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'ship'
  const now = attribute('iNow', 'vec4')
  const old = attribute('iOld', 'vec4')
  const col = attribute('iCol', 'vec4')
  const scale = attribute('iScale', 'vec4')
  const pitch = scale.w
  const p = positionGeometry.mul(scale.xyz)
  m.positionNode = movedPosition(turn(p, now.w, pitch).add(now.xyz), turn(p, old.w, pitch).add(old.xyz))
  m.normalNode = normalize(transformNormalToView(varying(turn(normalLocal, now.w, pitch))))
  const part = varying(attribute('part', 'vec4'))
  const use = varying(
    attribute('part', 'vec4')
      .w.mul(255 / 40)
      .round(),
  ).setInterpolation('flat')
  const is = (k: number) => select(use.sub(k).abs().lessThan(0.5), float(1), float(0))
  const base = part.rgb.mul(part.rgb)
  const color = mix(base, varying(col.rgb.mul(col.rgb)), is(1)).toVar()
  m.colorNode = color
  const glassy = select(base.r.lessThan(0.02).and(is(0).greaterThan(0.5)), float(1), float(0))
  m.roughnessNode = mix(mix(float(0.62), float(0.26), is(1)), float(0.08), glassy)
  m.clearcoatNode = is(1).mul(0.5)
  m.clearcoatRoughnessNode = float(0.12)
  const lamp = vec3(1, 0.93, 0.82)
    .mul(is(2))
    .mul(mix(float(0.05), float(0.22), world.night))
  const tail = vec3(1, 0.04, 0.02)
    .mul(is(3))
    .mul(mix(float(0.02), float(0.05), world.night))
  const sign = vec3(1, 0.8, 0.3)
    .mul(is(4))
    .mul(mix(float(0.01), float(0.03), world.night))
  applyCityLight(m, color, lamp.add(tail).add(sign))
  return m
}

/** 배의 형상 하나(종류 x 단계)를 매 프레임 다시 채워 그린다. */
export class ShipBatch {
  readonly mesh: Mesh
  private geo = new InstancedBufferGeometry()
  private a: InstancedBufferAttribute[] = []
  private cap = 0
  n = 0

  constructor(shape: BufferGeometry, material: MeshPhysicalNodeMaterial, cast: boolean) {
    this.geo.index = shape.index
    for (const [k, v] of Object.entries(shape.attributes)) this.geo.setAttribute(k, v as BufferAttribute)
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.grow(64)
    this.mesh = new Mesh(this.geo, material)
    this.mesh.frustumCulled = false
    this.mesh.castShadow = cast
    this.mesh.receiveShadow = true
  }

  private grow(n: number) {
    const keep = this.a.map((x) => x.array)
    this.cap = n
    const make = (name: string, bytes: boolean, i: number) => {
      const arr = bytes ? new Uint8Array(n * 4) : new Float32Array(n * 4)
      if (keep[i]) arr.set(keep[i] as never)
      const t = new InstancedBufferAttribute(arr, 4, bytes)
      t.setUsage(DynamicDrawUsage)
      this.geo.setAttribute(name, t)
      return t
    }
    for (const x of this.a) x.dispose()
    this.a = [make('iNow', false, 0), make('iOld', false, 1), make('iScale', false, 2), make('iCol', true, 3)]
  }

  begin() {
    this.n = 0
  }

  /** at = x, y, z, 방위, 기울기 */
  push(at: ArrayLike<number>, old: ArrayLike<number>, color: ArrayLike<number>, sx = 1, sy = 1, sz = 1) {
    if (this.n >= this.cap) this.grow(this.cap * 2)
    const o = this.n++ * 4
    const [now, was, sc, col] = this.a.map((x) => x.array as Float32Array)
    for (let k = 0; k < 4; k++) {
      now[o + k] = at[k]
      was[o + k] = old[k]
    }
    sc[o] = sx
    sc[o + 1] = sy
    sc[o + 2] = sz
    sc[o + 3] = at[4] ?? 0
    col[o] = color[0]
    col[o + 1] = color[1]
    col[o + 2] = color[2]
  }

  end() {
    for (const x of this.a) {
      x.clearUpdateRanges()
      x.addUpdateRange(0, this.n * 4)
      x.needsUpdate = this.n > 0
    }
    this.geo.instanceCount = this.n
    this.mesh.visible = this.n > 0
  }
}
