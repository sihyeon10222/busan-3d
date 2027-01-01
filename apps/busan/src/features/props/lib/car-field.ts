import { BufferAttribute, BufferGeometry, type Material, type Vector3 } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { loadBin } from '../../../shared/lib/loader'
import { InstanceField, packTilt } from '../../../shared/scene/instance-field'
import { toProto } from './draw-distance'
import { loadPropAssets, type PropAssets } from './prop-assets'
import { FLAG } from './prop-material'
import { BASE, STEP, emptyBlock } from './tile-points'
import { TileStream, type Later } from './tile-stream'

/**
 * 무엇을 그릴지. still = 세워 둔 차만(달리는 차는 다른 기능이 맡을 때),
 * far = 세워 둔 차 가운데 먼 것만(가까운 차까지 다른 기능이 맡을 때. traffic은 1.1km까지 그린다)
 */
export type CarMode = 'all' | 'still' | 'far' | 'none'
/** far에서 그리기 시작하는 거리(m) */
const FAR_FROM = 1000

/** scripts/web/export_props.py의 STATE */
const MOVING = 2
const QUEUE = 3
/** 차를 올려 두는 거리(m). 승용차의 마지막 단계가 닿는 거리보다 조금 멀다 */
const LOAD = 2600

export interface CarData {
  kinds: string[]
  tiles: Record<string, [number, number]>
  bin: Container
}

/** 차 원형과 배치. 움직이는 차를 만드는 쪽에서 원형만 가져다 쓸 수 있다. */
export const loadCarPrototypes = async () => {
  const [assets, bin] = await Promise.all([loadPropAssets(), loadBin('props/cars.bin')])
  const data: CarData = { kinds: bin.head.kinds as string[], tiles: bin.head.tiles as CarData['tiles'], bin }
  return { assets, data, protos: data.kinds.map((k) => toProto(assets, k)) }
}

/** 그릴 것이 없는 단계에 끼우는 넓이 0의 삼각형. 속성 구성은 다른 단계와 같아야 한다 */
const nothing = () => {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
  for (const k of ['normal', 'col', 'srf']) g.setAttribute(k, new BufferAttribute(k === 'normal' ? new Int8Array(12) : new Uint8Array(12), 4, true))
  g.setIndex([0, 1, 2])
  return g
}

/** 길 위의 차 15만 대. */
export class CarField {
  readonly field: InstanceField
  private stream: TileStream

  constructor(
    private data: CarData,
    assets: PropAssets,
    material: Material,
    later: Later,
    private mode: Exclude<CarMode, 'none'>,
  ) {
    const empty = nothing()
    const protos = data.kinds.map((k) => {
      const p = toProto(assets, k)
      return mode === 'far' ? { name: `far-${k}`, lods: [{ geometry: empty, until: FAR_FROM }, p.lods[p.lods.length - 1]] } : p
    })
    this.field = new InstanceField(protos, material)
    this.field.group.name = 'cars'
    this.stream = new TileStream(this.field, Object.keys(data.tiles), LOAD, (id, x, z) => this.block(id, x, z), later)
  }

  /** far는 다른 기능과 이어지는 거리가 맞아야 하므로 망원 배율을 쓰지 않는다 */
  reach(quality: number, zoom: number) {
    return this.mode === 'far' ? quality : zoom
  }

  update(eye: Vector3, scale: number) {
    this.stream.update(eye, scale)
  }

  private block(id: string, x0: number, z0: number) {
    const { data } = this.data.bin
    const p = data.k_pos as Uint16Array
    const dir = data.k_dir as Uint8Array
    const col = data.k_col as Uint8Array
    const [from, count] = this.data.tiles[id]
    const pick: number[] = []
    for (let i = from; i < from + count; i++) if (this.mode === 'all' || p[i * 4 + 3] >> 5 < MOVING) pick.push(i)
    const b = emptyBlock(pick.length)
    pick.forEach((i, j) => {
      const o = j * 4
      const s = i * 4
      const state = p[s + 3] >> 5
      b.proto[j] = p[s + 3] & 31
      b.pos[o] = p[s] * STEP + BASE[0] + x0
      b.pos[o + 1] = p[s + 1] * STEP + BASE[1]
      b.pos[o + 2] = p[s + 2] * STEP + BASE[2] + z0
      b.pos[o + 3] = ((dir[s] * 256 + dir[s + 1]) / 65535) * 2 * Math.PI
      b.scale.set([1, 1, 1, packTilt(0, Math.round((dir[s + 2] - 128) / 3))], o)
      b.color.set(col.subarray(s, s + 3), o)
      b.color[o + 3] = (state === QUEUE ? FLAG.brake : 0) | (state >= MOVING ? FLAG.driving : 0)
    })
    return b
  }
}
