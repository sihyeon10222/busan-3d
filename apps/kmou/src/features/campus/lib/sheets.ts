import {
  DynamicDrawUsage,
  FrontSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  PlaneGeometry,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three/webgpu'
import { NO_TILT, instanceTransform } from '../../../shared/scene/instance-field'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  attribute,
  cos,
  float,
  floor,
  positionGeometry,
  sin,
  step,
  texture,
  transformNormalToView,
  varying,
  vec2,
  vec3,
  type N,
  mix,
} from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { ROOM_AT_NIGHT } from './materials'
import type { RoomMaterials } from './materials'

/** 그림판(sign-atlas)의 한 칸: 왼쪽 위의 u, v와 폭, 높이(0~1) */
export type Rect = readonly [number, number, number, number]

export type Gain = [number, number, number]

/** 벽이나 화면에 붙는 네모 종이 한 장 */
export interface Sheet {
  x: number
  y: number
  z: number
  /** 원형의 +x(벽 속)를 돌린 각. 종이는 그 반대쪽을 본다 */
  yaw: number
  w: number
  h: number
  rect: Rect
  room: number
  /** 그 자리의 벽이 받는 빛이 방의 평균의 몇 배인지(하늘빛, 되비친 햇빛, 실내등. lib/wall-light.ts). 없으면 평균대로 */
  gain?: Gain
  /** 종이 안에서 시계 방향으로 돈 각(시곗바늘) */
  spin?: number
  /** 드러난 몫(글씨를 쓰는 동안 0에서 1로). lines = 몇 줄로 나눠 쓰는지 */
  shown?: number
  lines?: number
  /** 왼쪽부터 지워진 몫 */
  wiped?: number
  /** 책상 위에 눕힌다. 종이의 위쪽이 원형의 +x를 본다 */
  flat?: boolean
  /** 스스로 내는 빛(노출을 곱한 뒤의 밝기). 0이면 방의 빛만 받는다 */
  glow?: number
}

const dynamic = (data: Float32Array | Uint8Array, normalized = false) => {
  const a = new InstancedBufferAttribute(data, 4, normalized)
  a.setUsage(DynamicDrawUsage)
  return a
}

/** 종이 여러 장을 그리기 한 번으로 그린다. 장마다 자리와 그림의 칸이 다르다 */
export class SheetField {
  readonly mesh: Mesh
  private geo = new InstancedBufferGeometry()
  private pos!: InstancedBufferAttribute
  private size!: InstancedBufferAttribute
  private rect!: InstancedBufferAttribute
  private fx!: InstancedBufferAttribute
  private light!: InstancedBufferAttribute
  private cap = 0
  private sheets: Sheet[] = []

  constructor(material: Material, name: string) {
    const plane = new PlaneGeometry(1, 1)
    this.geo.index = plane.index
    this.geo.setAttribute('position', plane.attributes.position)
    this.geo.setAttribute('normal', plane.attributes.normal)
    this.geo.setAttribute('uv', plane.attributes.uv)
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.geo.instanceCount = 0
    this.mesh = new Mesh(this.geo, material)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.visible = false
    this.mesh.receiveShadow = true
    // 유리(8)보다 먼저. 문의 살창 너머로 보이는 게시판이 유리에 지워지지 않게 한다
    this.mesh.renderOrder = 7
    this.reserve(32)
  }

  private reserve(n: number) {
    if (n <= this.cap) return
    for (const a of [this.pos, this.size, this.rect, this.fx, this.light]) a?.dispose()
    this.cap = Math.ceil(n * 1.3)
    this.geo.setAttribute('iPos', (this.pos = dynamic(new Float32Array(this.cap * 4))))
    this.geo.setAttribute('iSize', (this.size = dynamic(new Float32Array(this.cap * 4))))
    this.geo.setAttribute('iRect', (this.rect = dynamic(new Float32Array(this.cap * 4))))
    this.geo.setAttribute('iFx', (this.fx = dynamic(new Float32Array(this.cap * 4))))
    this.geo.setAttribute('iLight', (this.light = dynamic(new Float32Array(this.cap * 4))))
  }

  /** 종이를 통째로 바꾼다. 앞의 것이 먼저 그려진다(뒤의 것이 위에 얹힌다) */
  fill(sheets: Sheet[]) {
    this.sheets = sheets
    this.reserve(sheets.length)
    sheets.forEach((_, i) => this.write(i))
    this.geo.instanceCount = sheets.length
    this.mesh.visible = sheets.length > 0
  }

  /** 종이 한 장의 값을 고친 뒤 부른다 */
  touch(s: Sheet) {
    const i = this.sheets.indexOf(s)
    if (i >= 0) this.write(i)
  }

  private write(i: number) {
    const s = this.sheets[i]
    ;(this.pos.array as Float32Array).set([s.x, s.y, s.z, s.yaw], i * 4)
    ;(this.size.array as Float32Array).set([s.w, s.h, s.spin ?? 0, s.flat ? 1 : 0], i * 4)
    ;(this.rect.array as Float32Array).set(s.rect, i * 4)
    ;(this.fx.array as Float32Array).set([s.shown ?? 1, s.wiped ?? 0, s.lines ?? 1, s.glow ?? 0], i * 4)
    ;(this.light.array as Float32Array).set([...(s.gain ?? [1, 1, 1]), s.room], i * 4)
    for (const a of [this.pos, this.size, this.rect, this.fx, this.light]) a.needsUpdate = true
  }

  dispose() {
    this.geo.dispose()
  }
}

/** 종이의 재질. 그 방의 구운 평균에 그 벽의 몫(gain)을 곱해 밝히고, glow가 있으면 화면처럼 스스로 빛난다. 알파로 섞으므로 글씨만 얹을 수 있다 */
export const createSheetMaterial = (mats: RoomMaterials, blank: Texture) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'campus-sheets'
  m.side = FrontSide
  m.transparent = true
  m.depthWrite = false
  const ip = attribute('iPos', 'vec4')
  const size = attribute('iSize', 'vec4')
  const rect = varying(attribute('iRect', 'vec4')).setInterpolation('flat')
  const fx = varying(attribute('iFx', 'vec4')).setInterpolation('flat')
  const light = varying(attribute('iLight', 'vec4')).setInterpolation('flat')
  const q = positionGeometry.xy
  const a = size.z
  const p = q.mul(size.xy)
  const right = p.x.mul(cos(a)).add(p.y.mul(sin(a)))
  const up = p.y.mul(cos(a)).sub(p.x.mul(sin(a)))
  const flat = size.w
  const lie = up.mul(flat)
  m.positionNode = movedPosition(vec3(right.mul(sin(ip.w)).add(lie.mul(cos(ip.w))), up.sub(lie), right.mul(cos(ip.w)).sub(lie.mul(sin(ip.w)))).add(ip.xyz))
  const upright = flat.oneMinus()
  m.normalNode = transformNormalToView(varying(vec3(cos(ip.w).negate().mul(upright), flat, sin(ip.w).mul(upright)))).normalize()
  const st: N = varying(vec2(q.x.add(0.5), float(0.5).sub(q.y)))
  const image = texture(blank, rect.xy.add(st.mul(rect.zw)))
  // 글씨: 줄마다 왼쪽에서 오른쪽으로 드러난다
  const order = floor(st.y.mul(fx.z).min(fx.z.sub(0.001)))
    .add(st.x)
    .div(fx.z)
  const alive = step(order, fx.x).mul(step(fx.y, st.x.add(0.0001)))
  const color = image.rgb
  m.colorNode = color.mul(fx.w.min(1).mul(0.9).oneMinus())
  m.opacityNode = image.a.mul(alive)
  m.roughnessNode = float(0.55)
  // 화면의 밝기는 노출을 곱한 뒤의 값으로 정한다
  mats.light(m, color, light.w.round().toUint(), color.mul(fx.w).div(world.exposure), light.xyz)
  return { material: m, image }
}

/** 움직이는 부품 하나의 자리. 크기는 원형에 곱하는 배율(x = 앞뒤, y = 위, z = 옆) */
export interface Piece {
  x: number
  y: number
  z: number
  yaw: number
  sx: number
  sy: number
  sz: number
  /** 기울기(shared/scene/instance-field의 packTilt) */
  tilt?: number
  color?: [number, number, number]
  room: number
}

/** 같은 부품 여러 개를 하나씩 움직일 수 있게 그린다(블라인드의 천, 떨어지는 캔). InstanceField는 칸마다 줄을 세워 하나만 고칠 수 없다 */
export class PieceField {
  readonly mesh: Mesh
  private geo = new InstancedBufferGeometry()
  private pos: InstancedBufferAttribute
  private scale: InstancedBufferAttribute
  private color: InstancedBufferAttribute
  private used = 0

  constructor(
    source: BufferGeometry,
    material: Material,
    name: string,
    private cap: number,
    cast = false,
  ) {
    this.geo.index = source.index
    for (const [k, a] of Object.entries(source.attributes)) this.geo.setAttribute(k, a)
    this.geo.boundingSphere = new Sphere(new Vector3(), 1e9)
    this.geo.setAttribute('iPos', (this.pos = dynamic(new Float32Array(cap * 4))))
    this.geo.setAttribute('iScale', (this.scale = dynamic(new Float32Array(cap * 4))))
    this.geo.setAttribute('iColor', (this.color = dynamic(new Uint8Array(cap * 4), true)))
    this.geo.instanceCount = 0
    this.mesh = new Mesh(this.geo, material)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.castShadow = cast
    this.mesh.receiveShadow = true
    this.mesh.visible = false
  }

  /** 자리 하나를 얻는다. set으로 값을 줄 때까지 보이지 않는다 */
  take() {
    const i = this.used++
    if (i >= this.cap) throw new Error(`부품 자리가 모자란다: ${this.mesh.name}`)
    this.geo.instanceCount = this.used
    this.mesh.visible = true
    this.hide(i)
    return i
  }

  set(i: number, p: Piece) {
    ;(this.pos.array as Float32Array).set([p.x, p.y, p.z, p.yaw], i * 4)
    ;(this.scale.array as Float32Array).set([p.sx, p.sy, p.sz, p.tilt ?? NO_TILT], i * 4)
    ;(this.color.array as Uint8Array).set([...(p.color ?? [1, 1, 1]).map((v) => Math.round(Math.sqrt(Math.min(1, v)) * 255)), p.room], i * 4)
    for (const a of [this.pos, this.scale, this.color]) a.needsUpdate = true
  }

  hide(i: number) {
    this.set(i, { x: 0, y: -1e4, z: 0, yaw: 0, sx: 1e-3, sy: 1e-3, sz: 1e-3, room: 0 })
  }

  dispose() {
    this.geo.dispose()
  }
}

/** 배의 밖에 달린 등(마스트등, 현등, 통로의 등). 낮에는 꺼진 흰 판이다 */
export const createNightGlow = () => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-night-glow'
  m.lights = false
  const col = varying(attribute('col', 'vec4'))
  m.colorNode = col.rgb
    .mul(col.rgb)
    .mul(vec3(1, 0.93, 0.8))
    .mul(world.night.mul(0.8).add(world.daylight.mul(0.4)))
  return m
}

/** 자판기 안판의 휘도. 천장의 LED 판(0.22)의 절반. 더 밝으면 노출이 닫혀 둘레의 벽이 어두워지고 음료의 색이 바랜다 */
const MACHINE = 0.11

/** 가구에서 스스로 빛나는 면(자판기의 진열창, 정수기의 표시등). 방의 등과 상관없이 늘 켜져 있고, 밤에는 실내등과 같은 몫으로 준다 */
export const createMachineGlow = () => {
  const m = new MeshBasicNodeMaterial()
  m.name = 'campus-machine-glow'
  // 화면 가림(AO)을 받지 않는다. 우묵한 진열창에 얼룩이 낀다
  m.lights = false
  const t = instanceTransform()
  m.positionNode = t.position
  const col = varying(attribute('col', 'vec4'))
  // 진열창의 음료: 위의 형광등과 뒤판이 비추는 만큼 옆면이 둥글게 어두워진다. 앞(-x)을 본 면이 가장 밝다
  const n = varying(attribute('normal', 'vec3'))
  const shade = float(0.35).add(n.x.negate().max(0).mul(0.65)).add(n.y.max(0).mul(0.25))
  m.colorNode = col.rgb
    .mul(col.rgb)
    .mul(shade)
    .mul(mix(float(MACHINE), float(MACHINE * ROOM_AT_NIGHT), world.night))
  return m
}
