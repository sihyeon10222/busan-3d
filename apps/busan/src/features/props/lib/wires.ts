import {
  BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  Sphere,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import {
  Fn,
  attribute,
  cross,
  float,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  positionGeometry,
  smoothstep,
  uniform,
  varying,
  vec3,
  vec4,
} from '../../../shared/tsl/tsl'
import { movedPosition } from '../../../shared/tsl/motion'
import { world } from '../../../shared/tsl/world'
import { eye } from './prop-material'
import { decodeSpans } from './street-points'
import { BASE, STEP } from './tile-points'
import { STRAND, strandsOf } from './wire-strands'

/** 전선이 옅어지기 시작하는 거리와 사라지는 거리(m) */
const FADE = [170, 380]
const CELL = 200
/**
 * 화면에서 띠가 가질 수 있는 가장 큰 반폭(화소). 카메라가 전선 바로 밑이나 옆에 서면 3cm 선도 수십 화소의 검은 띠가 되어 화면을 가른다.
 * 사진에서 전선은 가까워도 두세 화소다(사진기는 전선에 1m까지 다가가지 않는다).
 */
const MAX_HALF = 1.5
/** 카메라에 이보다 가까운 전선은 그리지 않고, 둘째 값부터 온전히 그린다(m) */
const NEAR = [1.2, 4.5]
/** 처진 가닥 하나를 나누는 토막 수 */
const BENDS = 6
/** 옛 타일의 전선(이미 토막 난 선분)은 지름 7cm로 구워져 있다. 실제 통신 케이블의 굵기로 줄인다 */
const OLD_THIN = 0.55

/** 가닥을 따라 놓인 띠: x = 가닥을 따라 0~1, y = 띠의 어느 쪽(-1, 1) */
const strip = (bends: number) => {
  const p: number[] = []
  const index: number[] = []
  for (let i = 0; i <= bends; i++) p.push(i / bends, -1, 0, i / bends, 1, 0)
  for (let i = 0; i < bends; i++) index.push(i * 2, i * 2 + 2, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 1)
  return { position: new BufferAttribute(new Float32Array(p), 3), index: new BufferAttribute(new Uint16Array(index), 1) }
}

/** 타일에 실린 점에서 전선의 종류를 찾는 데 쓰는 번호 */
export interface WireKinds {
  group: number
  span: number
  drop: number
}

/**
 * 전봇대 사이의 전선과 건물로 들어가는 인입선. 가닥마다 처진 띠 하나를 카메라를 보게 그린다.
 * 실제 굵기는 1~4cm라 조금만 멀어도 한 화소보다 가늘다. 띠는 한 화소 폭을 지키고, 모자란 굵기만큼 투명하게 해 깜박임을 막는다.
 * 그래서 가는 통신선 다발은 멀어지면 옅은 띠로 남는다(가닥을 지우지 않는다).
 */
export class Wires {
  /** 거리 1m에서 한 화소가 차지하는 폭(m) */
  private pixel = uniform(0.001)
  private material = new MeshBasicNodeMaterial()
  private bent = strip(BENDS)
  private straight = strip(1)
  private meshes: Mesh[] = []
  /** 지금 올려 둔 가닥의 수 */
  strands = 0

  /** level: 2 = 모든 가닥과 인입선, 1 = 굵은 줄만, 0 = 그리지 않는다 */
  constructor(
    private kinds: WireKinds,
    private level: number,
  ) {
    const m = this.material
    m.name = 'wires'
    m.transparent = true
    m.depthWrite = false
    m.side = 2
    const origin = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz
    const A = attribute('lineA', 'vec4')
    const B = attribute('lineB', 'vec4')
    const alpha = varying(float(0), 'wireAlpha')
    const ribbon = Fn(() => {
      const t = positionGeometry.x
      const a = A.xyz.add(origin).toVar()
      const b = B.xyz.add(origin).toVar()
      // 팽팽한 줄의 처짐은 포물선에 가깝다. 가운데가 B.w만큼 내려간다
      const droop = t.mul(t.oneMinus()).mul(4).mul(B.w)
      const p = mix(a, b, t)
        .sub(vec3(0, droop, 0))
        .toVar()
      const along = b.sub(a).sub(vec3(0, t.mul(-2).add(1).mul(4).mul(B.w), 0))
      const view = p.sub(eye).toVar()
      const d = view.length().toVar()
      const side = normalize(cross(along, view))
      const real = A.w
      const px = d.mul(this.pixel)
      const wide = max(real, px.mul(0.62)).min(px.mul(MAX_HALF)).toVar()
      alpha.assign(
        real
          .div(wide)
          .min(1)
          .mul(smoothstep(FADE[0], FADE[1], d).oneMinus())
          .mul(smoothstep(NEAR[0], NEAR[1], d)),
      )
      return p.add(side.mul(wide).mul(positionGeometry.y)).sub(origin)
    })
    m.positionNode = movedPosition(ribbon())
    // 검은 피복(반사율 3.5%)이라 하늘빛을 조금만 되비친다
    m.colorNode = vec3(world.hazeSky).mul(0.06)
    m.opacityNode = alpha
  }

  /** 타일의 전선을 칸으로 나눠 붙인다. 보이는 거리가 짧아 타일 통째로 그리면 대부분이 버려진다. */
  add(tile: Container, root: Object3D): Group {
    const group = new Group()
    group.name = 'wires'
    root.add(group)
    if (this.level <= 0) return group
    const spans = decodeSpans(tile, this.kinds.group, this.kinds.span, this.kinds.drop)
    const lines: number[] = []
    for (const s of spans) strandsOf(s, this.level, lines)
    // 경간 점이 없는 옛 타일은 구워 둔 선분을 그대로 쓴다
    const old = !spans.length
    if (old) this.segments(tile, lines)
    if (!lines.length) return group
    const cells = new Map<number, number[]>()
    for (let i = 0; i < lines.length; i += STRAND) {
      const key = Math.floor(lines[i] / CELL) * 64 + Math.floor(lines[i + 2] / CELL)
      const list = cells.get(key)
      if (list) list.push(i)
      else cells.set(key, [i])
    }
    const [x0, y0] = tile.head.origin as [number, number]
    const lo = new Vector3()
    const hi = new Vector3()
    const v = new Vector3()
    const shape = old ? this.straight : this.bent
    for (const list of cells.values()) {
      const A = new Float32Array(list.length * 4)
      const B = new Float32Array(list.length * 4)
      lo.setScalar(1e9)
      hi.setScalar(-1e9)
      list.forEach((i, k) => {
        A.set(lines.slice(i, i + 4), k * 4)
        B.set(lines.slice(i + 4, i + 8), k * 4)
        for (const o of [i, i + 4]) {
          // 처진 가운데가 양 끝보다 낮다
          lo.min(v.set(lines[o], lines[o + 1] - lines[i + 7], lines[o + 2]))
          hi.max(v.set(lines[o], lines[o + 1], lines[o + 2]))
        }
      })
      const g = new InstancedBufferGeometry()
      g.setAttribute('position', shape.position)
      g.setIndex(shape.index)
      g.setAttribute('lineA', new InstancedBufferAttribute(A, 4))
      g.setAttribute('lineB', new InstancedBufferAttribute(B, 4))
      g.instanceCount = list.length
      const c = lo.clone().add(hi).multiplyScalar(0.5)
      g.boundingSphere = new Sphere(c, hi.distanceTo(lo) * 0.5 + 2)
      const m = new Mesh(g, this.material)
      m.name = 'wires'
      m.position.set(x0 + BASE[0], BASE[1], BASE[2] - y0)
      m.matrixAutoUpdate = false
      m.updateMatrix()
      m.renderOrder = 20
      m.userData.strands = list.length
      group.add(m)
      this.meshes.push(m)
    }
    return group
  }

  /** 옛 타일의 선분(l_a, l_b: 양 끝과 반지름 mm)을 처짐 없는 가닥으로 옮긴다. */
  private segments(tile: Container, out: number[]) {
    const a = tile.data.l_a as Uint16Array | undefined
    if (!a?.length) return
    const b = tile.data.l_b as Uint16Array
    for (let i = 0; i < a.length; i += 4) {
      out.push(a[i] * STEP, a[i + 1] * STEP, a[i + 2] * STEP, (a[i + 3] / 1000) * OLD_THIN, b[i] * STEP, b[i + 1] * STEP, b[i + 2] * STEP, 0)
    }
  }

  update(camera: PerspectiveCamera, height: number) {
    this.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height
    this.meshes = this.meshes.filter((m) => m.parent?.parent?.parent)
    let n = 0
    for (const m of this.meshes) {
      const s = m.geometry.boundingSphere!
      m.visible =
        Math.hypot(
          m.position.x + s.center.x - camera.position.x,
          m.position.y + s.center.y - camera.position.y,
          m.position.z + s.center.z - camera.position.z,
        ) <
        FADE[1] + s.radius
      if (m.visible) n += m.userData.strands as number
    }
    this.strands = n
  }
}
