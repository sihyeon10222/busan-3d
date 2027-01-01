import {
  AdditiveBlending,
  BufferAttribute,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  Sphere,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import {
  Fn,
  attribute,
  atan,
  cross,
  exp,
  float,
  floor,
  fract,
  max,
  mix,
  modelWorldMatrix,
  positionPrevious,
  positionWorld,
  select,
  smoothstep,
  uniform,
  uv,
  varying,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { cityUv, lampTint, lampsOn, maps, nightFx, paved, world } from '../../../shared/tsl/world'
import { SHINE, overRoad, shineAtNight } from '../../../shared/tsl/reflective'
import { GLINT } from './glint-values'

interface Block {
  x: number
  z: number
  first: number
  count: number
  low: number
  high: number
}

/** 줄무늬 하나를 시선 쪽으로 나누는 칸. 비탈에서 바닥을 따라가게 한다 */
const ROWS = 6
/** 바닥에 묻히지 않게 눈 쪽으로 당기는 몫(거리의)과 상한(m). 시선을 따라 당기므로 화면의 자리는 그대로다 */
const PULL = { share: 0.06, most: 6, lift: 0.05 }
/** 간판 둘레의 번짐: 반지름(m), 화면 밝기, 가장 작은 반지름(화소) */
const HALO = { base: 0.8, grow: 0.34, level: 0.09, pixels: 2.4 }

/**
 * 등과 간판이 길바닥에 길쭉하게 비친 빛(scripts/web/bake_glints.py)과 간판 둘레의 번짐.
 * 화면 공간 반사는 0단계에만 있고 화면 밖의 불빛을 모른다. 불빛마다 비친 자리를 계산해 바닥에 눕힌 띠를 그리면 모든 단계에서, 멀어져도 남는다.
 * 건물에 가린 불빛은 구워 둔 방위마다의 트인 거리로 뺀다.
 */
export class GlintStreaks {
  readonly group = new Group()
  readonly stats = { glints: 0, megabytes: 0 }
  private eye = uniform(new Vector3())
  private pixel = uniform(0.001)
  private range = uniform(GLINT.range as number)
  /** 화면에서 값을 찾을 때 바꿔 본다 */
  readonly level = uniform(GLINT.level as number)
  private size = new Vector2()
  private blocks: { meshes: Mesh[]; x: number; z: number; high: number }[] = []
  private side: number

  /** share = 묶음마다 그리는 몫(0~1, 센 것부터)이자 그리는 거리를 줄이는 정도. 기기 단계가 정한다 */
  constructor(data: Container, share: number) {
    // 바다의 반사 그림은 이름이 night로 시작하는 것을 그리지 않는다(sea/lib/mirror.ts)
    this.group.name = 'night-glints'
    const head = data.head as unknown as { block: number; low: number; span: number; reach: number; most: number; blocks: Block[] }
    const { g_at, g_col, g_see } = data.data as unknown as { g_at: Uint16Array; g_col: Uint8Array; g_see: Uint16Array }
    this.side = head.block
    this.range.value = GLINT.range * Math.sqrt(share)
    const scale = new Vector3(head.block, head.span, head.block)
    const streak = this.streak(scale, head.low, head.reach, head.most)
    const halo = this.halo(scale, head.low, head.reach, head.most)
    const strip = { at: [] as number[], uv: [] as number[], index: [] as number[] }
    for (let i = 0; i <= ROWS; i++)
      for (const x of [-1, 1]) {
        strip.at.push(x, i / ROWS, 0)
        strip.uv.push((x + 1) / 2, i / ROWS)
      }
    for (let i = 0; i < ROWS; i++) strip.index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2)
    const quad = { at: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], index: [0, 1, 2, 0, 2, 3] }
    const shapes = [strip, quad].map((s) => ({
      at: new BufferAttribute(new Float32Array(s.at), 3),
      uv: new BufferAttribute(new Float32Array(s.uv), 2),
      index: new BufferAttribute(new Uint16Array(s.index), 1),
    }))
    for (const b of head.blocks) {
      const n = Math.max(1, Math.round(b.count * share))
      const cut = <T extends Uint8Array | Uint16Array>(a: T) => new InstancedBufferAttribute(a.slice(b.first * 4, (b.first + n) * 4), 4, true)
      const own = { iAt: cut(g_at), iCol: cut(g_col), iSee: cut(g_see) }
      const meshes = shapes.map((s, k) => {
        const g = new InstancedBufferGeometry()
        g.setAttribute('position', s.at)
        g.setAttribute('uv', s.uv)
        g.setIndex(s.index)
        for (const [name, a] of Object.entries(own)) g.setAttribute(name, a)
        g.instanceCount = n
        const half = (b.high - b.low) / 2
        // 띠는 불빛에서 눈 쪽으로 뻗어 묶음 밖으로 나간다. 상자를 그리는 거리만큼 키우면 거르지 못하므로 거리로만 거른다
        g.boundingSphere = new Sphere(new Vector3(head.block / 2, b.low + half, head.block / 2), Math.hypot(head.block * 0.7072, half) + 20)
        const m = new Mesh(g, k ? halo : streak)
        m.name = 'night-glints'
        m.position.set(b.x, 0, b.z)
        m.matrixAutoUpdate = false
        m.updateMatrix()
        m.renderOrder = k ? 31 : 28
        m.frustumCulled = k === 1
        m.visible = false
        this.group.add(m)
        return m
      })
      this.blocks.push({ meshes, x: b.x, z: b.z, high: b.high })
      this.stats.glints += n
      this.stats.megabytes += (n * 20) / 1048576
    }
  }

  /** 두 재질이 함께 쓰는 값: 불빛의 자리, 발밑의 높이, 눈까지의 방향과 거리, 색 x 세기(가려졌으면 0) */
  private source(scale: Vector3, low: number, reach: number, most: number) {
    const iAt = attribute('iAt', 'vec4')
    const iCol = attribute('iCol', 'vec4')
    const see = attribute('iSee', 'vec4').mul(65535)
    const local = vec3(iAt.x.mul(scale.x), iAt.y.mul(scale.y).add(low), iAt.z.mul(scale.z))
    const at = modelWorldMatrix.mul(vec4(local, 1)).xyz.toVar()
    const foot = iAt.w.mul(scale.y).add(low)
    const off = vec3(this.eye).xz.sub(at.xz).toVar()
    const away = off.length().max(0.5).toVar()
    const lamp = iCol.x.lessThan(0.01)
    const deck = lamp.and(iCol.z.greaterThan(0.5))
    const turn = atan(off.y, off.x)
      .div(Math.PI * 2)
      .add(1)
      .fract()
      .mul(16)
      .add(15.5)
      .toVar()
    const open = (k: N): N => {
      const i = floor(k).mod(16).toVar()
      const word = select(i.lessThan(4), see.x, select(i.lessThan(8), see.y, select(i.lessThan(12), see.z, see.w)))
      const v = floor(word.div(float(16).pow(i.mod(4))).add(1e-3))
        .mod(16)
        .toVar()
      // 끝까지 트인 방위(15)는 더 먼 곳에서도 보인다고 본다
      const until = select(v.greaterThan(14.5), float(1e5), v.div(15).mul(reach).add(6))
      return smoothstep(until.mul(0.85), until, away).oneMinus()
    }
    const clear = mix(open(turn), open(turn.add(1)), fract(turn))
    const power = iCol.w.mul(iCol.w).mul(most)
    const near = smoothstep(this.range.mul(GLINT.fade), this.range, away).oneMinus()
    const aloft = smoothstep(GLINT.high[0], GLINT.high[1], vec3(this.eye).y.sub(at.y)).oneMinus()
    return {
      at,
      foot,
      off,
      away,
      lamp,
      deck,
      power,
      tone: select(lamp, lampTint(at.xz), iCol.rgb.mul(iCol.rgb)),
      shown: clear.mul(near).mul(aloft).mul(lampsOn.min(1)).mul(nightFx.glints).div(world.exposure),
    }
  }

  private base(name: string) {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide })
    m.name = name
    return m
  }

  private streak(scale: Vector3, low: number, reach: number, most: number) {
    const m = this.base('night-glint')
    const s = this.source(scale, low, reach, most)
    const corner = attribute('position', 'vec3')
    const h = vec3(this.eye).y.sub(s.foot).toVar()
    const lamp = s.at.y.sub(s.foot).max(0.6).toVar()
    const [near, far] = GLINT.stretch
    // 거울 자리(ln = 0)를 사이에 두고 높이의 배율을 로그로 고르게 나눈다
    const ln = mix(float(Math.log(near)), float(Math.log(far)), corner.y)
    const t = s.away
      .mul(h.max(0.3))
      .div(h.max(0.3).add(lamp.mul(exp(ln))))
      .toVar()
    const dir = s.off.div(s.away)
    const half = t.mul(GLINT.spread).add(s.power.sqrt().mul(GLINT.half)).max(t.mul(this.pixel).mul(1.2))
    m.positionNode = Fn(() => {
      const xz = vec3(this.eye)
        .xz.sub(dir.mul(t))
        .add(vec3(dir.y.negate(), 0, dir.x).xz.mul(corner.x.mul(half)))
        .toVar()
      const y = select(s.deck, s.foot, maps.terrain.sample(cityUv(vec3(xz.x, 0, xz.y))).level(0).r).add(PULL.lift)
      const p = vec3(xz.x, y, xz.y).toVar()
      const view = vec3(this.eye).sub(p)
      const d = view.length()
      p.addAssign(view.div(d.max(0.01)).mul(d.mul(PULL.share).min(PULL.most)))
      // 묶음의 자리만큼 되돌린다(행렬이 다시 더한다)
      p.subAssign(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz)
      positionPrevious.assign(p)
      return p
    })()
    const cos = h.max(0.05).div(h.mul(h).add(t.mul(t)).sqrt())
    const color = varying(
      s.tone
        .mul(s.shown)
        .mul(s.power.div(7).pow(1.3).min(2.2))
        .mul(this.level)
        .mul(s.away.div(GLINT.fall).pow2().add(1).reciprocal())
        .mul(cos.oneMinus().pow(3.2).mul(0.95).add(0.05))
        .mul(smoothstep(0.2, 0.8, h))
        .mul(smoothstep(2, 7, s.away)),
    )
    const along = varying(ln)
    const v = uv()
    const x = v.x.mul(2).sub(1)
    const body = exp(x.mul(x).mul(-3.2)).mul(smoothstep(1, 0.7, x.abs()))
    // 눈 쪽은 천천히, 불빛 쪽은 빨리 옅어진다. 두 끝에서 0이 된다
    const tail = exp(along.mul(along).mul(-0.62))
      .mul(smoothstep(0, 0.12, v.y))
      .mul(smoothstep(0, 0.12, v.y.oneMinus()))
    // 띠는 눈 쪽으로 길게 뻗어 해변의 모래와 공원의 풀밭까지 온다. 그런 땅은 불빛을 비추지 않는다
    const floor = paved(positionWorld).toVar()
    const light = color.mul(body).mul(tail).mul(floor).toVar()
    m.colorNode = vec4(light, 1)
    // 거의 보이지 않는 가장자리는 버려 바닥의 반사 표시를 건드리지 않는다
    m.maskNode = body.mul(tail).mul(floor).greaterThan(0.01)
    m.mrtNode = overRoad(...shineAtNight(...SHINE.asphalt))
    return m
  }

  private halo(scale: Vector3, low: number, reach: number, most: number) {
    const m = this.base('night-sign-halo')
    const s = this.source(scale, low, reach, most)
    const corner = attribute('position', 'vec3')
    const view = vec3(this.eye).sub(s.at)
    const dist = view.length().max(0.01).toVar()
    const real = s.power.sqrt().mul(HALO.grow).add(HALO.base).toVar()
    const radius = select(s.lamp, float(0), max(real, dist.mul(this.pixel).mul(HALO.pixels))).toVar()
    m.positionNode = Fn(() => {
      const dir = view.div(dist).toVar()
      const right = cross(vec3(0, 1, 0), dir)
        .normalize()
        .toVar()
      const up = cross(dir, right)
      const p = s.at
        .add(right.mul(corner.x.mul(radius)))
        .add(up.mul(corner.y.mul(radius)))
        .add(dir.mul(dist.mul(0.05).clamp(0.4, 4)))
        .sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz)
        .toVar()
      positionPrevious.assign(p)
      return p
    })()
    const color = varying(
      mix(s.tone, vec3(1), 0.12)
        .mul(s.shown)
        .mul(HALO.level)
        .mul(s.power.div(7).sqrt().min(1.6))
        .mul(real.div(radius.max(1e-3)).min(1).pow(1.2))
        .mul(smoothstep(3, 9, dist)),
    )
    const r = uv().sub(0.5).length().mul(2)
    m.maskNode = r.lessThan(0.85)
    m.colorNode = vec4(color.mul(r.oneMinus().max(0).pow(2.4)), 1)
    return m
  }

  update(renderer: WebGPURenderer, camera: PerspectiveCamera) {
    this.group.visible = world.night.value > 0.25 && nightFx.glints.value > 0
    if (!this.group.visible) return
    const { x, y, z } = camera.position
    const far = this.range.value as number
    for (const b of this.blocks) {
      const dx = Math.max(b.x - x, 0, x - b.x - this.side)
      const dz = Math.max(b.z - z, 0, z - b.z - this.side)
      // 높이 오르면 비친 줄은 등 밑의 점이 되어 보이지 않는다(셰이더가 먼저 옅게 지운다)
      const on = Math.hypot(dx, dz) < far && y - b.high < GLINT.high[1]
      for (const m of b.meshes) m.visible = on
    }
    ;(this.eye.value as Vector3).copy(camera.position)
    const h = renderer.getDrawingBufferSize(this.size).y
    this.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, h)
  }
}
