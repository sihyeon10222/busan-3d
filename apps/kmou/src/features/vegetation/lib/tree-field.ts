import { Frustum, Group, Matrix4, Vector3, type Mesh, type PerspectiveCamera } from 'three/webgpu'
import { InstanceField, type InstanceBlock } from '../../../shared/scene/instance-field'
import { world } from '../../../shared/tsl/world'
import { createBarkMaterial } from './bark-material'
import { createFarHedge } from './far-hedge'
import { createFarTreeMaterial } from './far-tree-material'
import type { TreeLight } from './leaf-material'
import { cardGeometry, type TreeAssets, type TreeParts } from './tree-assets'
import { TreeBatch } from './tree-batch'
import { FAR, FAR_KINDS, type TreeBlock } from './tree-block'
import { TreeList, touches } from './tree-list'
import { createTreeMaterial } from './tree-material'
import { span, treeView, type TreeRange } from './tree-view'
import type { ViewSheet } from './view-sheet'

/** 단계가 바뀌는 거리(m)와 겹치는 너비의 절반. 카드가 한 장씩 바뀌므로 넉넉히 겹쳐도 비쳐 보이지 않는다 */
const NEAR = { at: 15, band: 3 }
const NEAR_FINE = { at: 20, band: 4 }
const MID = { at: 50, band: 8 }
const LOW = { at: 110, band: 9 }
/** 산울타리는 그림 한 장으로 바꾸지 않는다. 가벼운 형상이 여기까지 맡고 그 뒤는 상자(far-hedge.ts)가 맡는다 */
const HEDGE = { at: 420, band: 40 }
/** 이 거리까지 잎 카드가, 그 뒤로 SHADOW까지는 해 쪽으로 세운 그림 한 장이 그림자를 드리운다 */
const CAST_NEAR = 26
const CAST = 62
const SHADOW = 640
/** 먼 나무의 컬링 칸(m) */
const COARSE = 125
/** 카메라가 이만큼(m) 움직이거나 조금(약 1.5도) 돌면 다시 고른다 */
const STEP = 1.2
const TURN = 0.99966

export interface TreeLook {
  /** 거리 배율(그래픽 단계) */
  distance: number
  /** 시간 누적이 있어 잡음을 부드럽게 섞을 수 있는지 */
  soft: boolean
  leafLight: TreeLight
  /** 최고 단계: 잎 한 장 한 장이 보이는 형상을 더 멀리까지 쓰고, 바로 곁의 나무 그림자에도 잎을 살린다 */
  fine: boolean
  barkLight: Parameters<typeof createBarkMaterial>[1]
}

interface Stage {
  batches: TreeBatch[]
  /** 맡는 거리(m): 여기부터, 여기까지 */
  span(kind: number): [number, number]
  cast: boolean
  picked: number[][]
}

/**
 * 나무를 거리마다 다른 형상으로 그린다. 가까운 단계는 한 그루씩 골라 채우고(TreeList), 먼 단계는 종류를 가리지 않고 그림 한 장을 칸째로 그린다(InstanceField).
 * 단계가 바뀌는 자리의 겹침은 셰이더가 그루마다의 정확한 거리로 정한다.
 */
export class TreeField {
  readonly group = new Group()
  private list = new TreeList()
  private stages: Stage[] = []
  private far: InstanceField
  private hedges: InstanceField
  private isHedge: (kind: number) => boolean
  private balls
  private reach: number
  /** 나무마다의 마지막 거리. 가까운 나무부터 그리려고 적어 둔다 */
  private away = new Float32Array(0)
  private eye = new Vector3(1e9, 0, 0)
  private dir = new Vector3()
  private sun = new Vector3()
  private lens = 0

  constructor(assets: TreeAssets, views: ViewSheet, look: TreeLook) {
    const { distance: quality, soft } = look
    const leaves = createTreeMaterial(assets, look.leafLight, soft)
    const bark = createBarkMaterial(assets, look.barkLight)
    this.balls = assets.frames
    const hedge = (i: number) => assets.names[i].startsWith('hedge')
    const s = (a: number, b: number, c: number, d: number) => span(a * quality, b, c * quality, d)
    const always = -1e4
    const never = s(always, 1, always + 9, 1)
    type Edge = { at: number; band: number }
    const none: Edge = { at: always, band: 0 }
    const stage = (name: string, parts: TreeParts[], from: Edge, to: (i: number) => Edge, cast = false) => {
      const batches = assets.names.map((n, i) => {
        const b = new TreeBatch(`${n}/${name}`, parts[i], leaves, bark, cast)
        const own = s(from.at, from.band || 1, to(i).at, to(i).band)
        this.mark(b.mesh, cast ? { shape: never, cast: own } : { shape: own, cast: never }, -1)
        this.group.add(b.mesh)
        return b
      })
      this.stages.push({
        batches,
        cast,
        picked: batches.map(() => []),
        span: (i) => [from.at * quality - from.band, to(i).at * quality + to(i).band],
      })
    }
    const last = (i: number) => (hedge(i) ? HEDGE : LOW)
    const near = look.fine ? NEAR_FINE : NEAR
    if (assets.near) stage('near', assets.near, none, () => near)
    stage('mid', assets.mid, assets.near ? near : none, () => MID)
    stage('low', assets.far, MID, last)
    // 그림자만 드리우는 묶음: 바로 곁은 잎이 살아 있는 형상이, 조금 멀면 가벼운 형상이 맡는다
    const close = { at: CAST_NEAR, band: 1 }
    if (look.fine) stage('cast-mid', assets.mid, none, () => close, true)
    stage('cast-low', assets.far, look.fine ? close : none, () => ({ at: CAST, band: 1 }), true)
    this.reach = Math.max(HEDGE.at + HEDGE.band, LOW.at) * quality

    const card = cardGeometry()
    this.far = new InstanceField(
      FAR_KINDS.map((k) => ({
        name: `far-${k}`,
        // InstanceField는 칸 가운데까지의 거리에서 칸 반지름의 0.6배를 뺀 값으로 고른다. 칸 구석의 나무와 카메라가 움직인 몫까지 덮는 여유다
        lods: k === 'none' ? [] : [{ geometry: card, until: (FAR[k].at + FAR[k].band) * quality + COARSE * 0.3, cast: k !== 'shrub' }],
      })),
      createFarTreeMaterial(assets, views, look.leafLight, soft),
      COARSE,
    )
    this.far.group.children.forEach((o, i) => {
      const f = FAR[FAR_KINDS[i]]
      // 가까운 나무는 맨 먼저 그려 뒤의 땅과 건물이 깊이 검사에서 걸러지게 하고, 먼 나무는 거꾸로 건물 뒤에 숨도록 맨 나중에 그린다
      this.mark(o as Mesh, { shape: s(LOW.at, LOW.band, f.at, f.band), cast: s(CAST, 1, Math.min(SHADOW, f.at), 1) }, 4)
    })
    this.group.add(this.far.group)
    this.isHedge = hedge
    this.hedges = createFarHedge(look.leafLight as Parameters<typeof createFarHedge>[0], HEDGE.at * quality, quality)
    this.group.add(this.hedges.group)
  }

  private mark(m: Mesh, range: TreeRange, order: number) {
    m.traverse((q) => {
      q.userData.range = range
      // 줄기는 구멍을 뚫지 않으므로 잎보다 먼저 그려 뒤의 잎을 가린다
      q.renderOrder = q === m ? order : order - 0.5
    })
  }

  get counts() {
    return { solid: this.stages.map((t) => t.batches.reduce((n, b) => n + b.count, 0)), far: this.far.instances }
  }

  add(id: string, b: TreeBlock) {
    this.list.add(b)
    this.away = new Float32Array(this.list.kind.length)
    const block: InstanceBlock = { count: b.count, proto: b.far, pos: b.pos, scale: b.scale, color: b.color }
    this.far.add(id, block)
    const rows = Array.from(b.kind.keys()).filter((i) => this.isHedge(b.kind[i]))
    const cut = <A extends Float32Array | Uint8Array>(a: A): A => {
      const out = new (a.constructor as new (n: number) => A)(rows.length * 4)
      rows.forEach((i, k) => out.set(a.subarray(i * 4, i * 4 + 4), k * 4))
      return out
    }
    this.hedges.add(id, { count: rows.length, proto: new Uint16Array(rows.length), pos: cut(b.pos), scale: cut(b.scale), color: cut(b.color) })
    this.eye.set(1e9, 0, 0)
  }

  update(camera: PerspectiveCamera) {
    this.far.update(camera)
    this.hedges.update(camera)
    const eye = treeView.eye.value as Vector3
    const dir = camera.getWorldDirection(new Vector3())
    const sun = world.sunDir.value as Vector3
    const lens = camera.projectionMatrix.elements[0] + camera.projectionMatrix.elements[5] * 1e3
    if (lens === this.lens && eye.distanceTo(this.eye) < STEP && dir.dot(this.dir) > TURN && sun.distanceTo(this.sun) < 0.03) return
    this.eye.copy(eye)
    this.dir.copy(dir)
    this.sun.copy(sun)
    this.lens = lens
    const view = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    const slack = STEP + 0.3
    const { pos, kind, scale } = this.list
    for (const t of this.stages) for (const p of t.picked) p.length = 0
    // 그림자는 해를 등진 쪽으로 눕는다. 낮은 해일수록 화면 밖의 나무가 드리운 그림자가 화면에 든다
    const down = Math.max(0.2, sun.y)
    this.list.near(eye, this.reach, view, this.balls, slack, (i, d, seen) => {
      const k = kind[i]
      this.away[i] = d
      for (const t of this.stages) {
        const [from, to] = t.span(k)
        if (d < from - slack || d > to + slack) continue
        if (!seen && !t.cast) continue
        if (!seen) {
          const ball = this.balls[k]
          const high = ball.center * 2 * scale[i * 4 + 1]
          let shown = false
          for (let q = 1; q <= 3 && !shown; q++) {
            const l = ((high / down) * q) / 3
            shown = touches(
              view,
              pos[i * 4] - sun.x * l,
              pos[i * 4 + 1] + ball.center * (1 - q / 3),
              pos[i * 4 + 2] - sun.z * l,
              ball.radius * scale[i * 4] + slack + d * 0.03,
            )
          }
          if (!shown) continue
        }
        t.picked[k].push(i)
      }
    })
    // 구멍 뚫린 잎은 GPU가 가림을 미리 알 수 없다. 앞의 나무부터 그려 뒤의 잎을 깊이 검사에서 거른다
    for (const t of this.stages) t.batches.forEach((b, k) => b.fill(this.list, t.cast ? t.picked[k] : t.picked[k].sort((p, q) => this.away[p] - this.away[q])))
  }
}
