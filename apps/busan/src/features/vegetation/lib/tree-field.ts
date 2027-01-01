import { Group, type PerspectiveCamera } from 'three/webgpu'
import { InstanceField, type InstanceBlock, type Proto } from '../../../shared/scene/instance-field'
import { createFarTreeMaterial } from './far-tree-material'
import { cardGeometry, type TreeAssets } from './tree-assets'
import { FAR, FAR_KINDS, type TreeBlock } from './tree-block'
import { createTreeMaterial } from './tree-material'
import { span, type TreeRange } from './tree-view'

/** 단계가 바뀌는 거리(m)와 겹치는 너비. 두 단계의 윤곽이 조금 달라 넓게 겹치면 가만히 서서 볼 때 반투명한 테두리가 남는다 */
const NEAR = { at: 48, band: 2.5 }
const MID = { at: 135, band: 7 }
/** 가로수는 이 거리까지 잎 카드가, 그 뒤로 SHADOW까지는 해 쪽으로 세운 그림 한 장이 그림자를 드리운다. 숲 나무는 처음부터 그림이 맡는다(바닥 그늘이 보이지 않는다) */
const CAST = 62
const SHADOW = 640
/** 숲 바닥의 덤불은 여기까지만 그린다. 그 밖에서는 내려앉은 덮개가 덤불로 보인다 */
const SHRUB = { at: 135, band: 15 }
/** 컬링 칸의 크기(m). 형상이 무거운 가까운 단계는 잘게 나눠 화면 밖의 나무를 덜 그린다 */
const FINE = 31.25
const MEDIUM = 62.5
const COARSE = 125

/**
 * 나무를 겹겹의 InstanceField로 그린다. InstanceField는 칸 단위로 단계를 고르므로 이웃한 단계를 넉넉히 겹쳐 두고,
 * 그루마다의 정확한 거리와 겹침은 셰이더가 정한다(먼 단계는 종류를 가리지 않고 한 번에 그린다).
 */
export class TreeField {
  readonly group = new Group()
  private near: InstanceField
  private mid: InstanceField
  /** 가까운 가로수의 그림자. 가까운 단계의 형상은 무거워 중간 단계의 형상이 대신 드리운다 */
  private shade: InstanceField
  private far: InstanceField
  private all: InstanceField[]
  private lods: Record<'near' | 'mid' | 'shade' | 'far', Proto[]>
  private shrub: number
  private quality = 0

  /** shape = 형상으로 그리는 거리(NEAR, MID, CAST)의 배율. 기기 단계가 정한다 */
  constructor(
    assets: TreeAssets,
    quality = 1,
    private shape = 1,
  ) {
    const material = createTreeMaterial(assets)
    this.shrub = assets.names.indexOf('shrub_a')
    // 거리(until)는 setQuality가 적는다
    const protos = (geo: TreeAssets['near'], cast: boolean): Proto[] => assets.names.map((name, i) => ({ name, lods: [{ geometry: geo[i], until: 0, cast }] }))
    this.lods = { near: protos(assets.near, false), mid: protos(assets.mid, false), shade: protos(assets.mid, true), far: [] }
    this.near = new InstanceField(this.lods.near, material, FINE, 0)
    this.mid = new InstanceField(this.lods.mid, material, MEDIUM, 0)
    this.shade = new InstanceField(this.lods.shade, material, FINE)
    const card = cardGeometry()
    this.lods.far = FAR_KINDS.map((k) => ({ name: `far-${k}`, lods: k === 'scrub' ? [] : [{ geometry: card, until: 0, cast: true }] }))
    this.far = new InstanceField(this.lods.far, createFarTreeMaterial(assets), COARSE)
    this.all = [this.near, this.mid, this.shade, this.far]
    for (const f of this.all) {
      this.group.add(f.group)
      // 가까운 나무는 맨 먼저 그려 뒤의 땅과 건물이 깊이 검사에서 걸러지게 하고, 먼 나무는 거꾸로 건물 뒤에 숨도록 맨 나중에 그린다
      for (const o of f.group.children) o.renderOrder = f === this.far ? 4 : -1
    }
    this.setQuality(quality)
  }

  /** 화질 칸이 바뀌면 단계가 바뀌는 거리를 다시 적는다. 나무 자리는 그대로 두므로 가볍다. */
  setQuality(quality: number) {
    if (quality === this.quality) return
    this.quality = quality
    const close = quality * this.shape
    // InstanceField는 칸 가운데까지의 거리에서 칸 반지름의 0.6배를 뺀 값으로 고른다. 칸 구석의 나무와 카메라가 움직인 몫(6m)까지 덮는 여유다
    const until = (list: Proto[], cell: number, edge: (i: number) => number) => list.forEach((q, i) => q.lods.forEach((l) => (l.until = edge(i) + cell * 0.3)))
    until(this.lods.near, FINE, () => (NEAR.at + NEAR.band) * close)
    until(this.lods.mid, MEDIUM, () => (MID.at + MID.band) * close)
    until(this.lods.shade, FINE, () => CAST * close)
    until(this.lods.far, COARSE, (i) => (FAR[FAR_KINDS[i]].at + FAR[FAR_KINDS[i]].band) * quality)
    const always = -1e4
    const never = span(always, 1, always + 9, 1)
    this.assign(this.near, () => ({ shape: span(always, 1, NEAR.at * close, NEAR.band), cast: never }))
    this.assign(this.mid, (i) => {
      const end = i === this.shrub ? SHRUB : MID
      return { shape: span(NEAR.at * close, NEAR.band, end.at * close, end.band), cast: never }
    })
    this.assign(this.shade, () => ({ shape: never, cast: span(always, 1, CAST * close, 1) }))
    this.assign(this.far, (i) => {
      const f = FAR[FAR_KINDS[i]]
      return {
        shape: span(MID.at * close, MID.band, f.at * quality, f.band),
        cast: span(FAR_KINDS[i] === 'street' ? CAST * close : always, 1, Math.min(SHADOW, f.at) * quality, 1),
      }
    })
    for (const f of this.all) f.refresh()
  }

  private assign(f: InstanceField, range: (i: number) => TreeRange) {
    f.group.children.forEach((o, i) => (o.userData.range = range(i)))
  }

  get counts() {
    return { near: this.near.instances, mid: this.mid.instances, shade: this.shade.instances, far: this.far.instances }
  }

  add(id: string, b: TreeBlock) {
    const block: InstanceBlock = { count: b.count, proto: b.kind, pos: b.pos, scale: b.scale, color: b.color }
    for (const f of b.street ? [this.near, this.mid, this.shade] : [this.near, this.mid]) f.add(id, block)
    this.far.add(id, { ...block, proto: b.far })
  }

  remove(id: string) {
    for (const f of this.all) f.remove(id)
  }

  update(camera: PerspectiveCamera) {
    for (const f of this.all) f.update(camera)
  }
}
