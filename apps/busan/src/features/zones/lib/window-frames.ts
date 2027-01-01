import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshPhysicalNodeMaterial, Sphere, Vector3 } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { movedPosition } from '../../../shared/tsl/motion'
import { attribute, cos, float, positionGeometry, normalLocal, sin, transformNormalToView, varying, vec3, type N } from '../../../shared/tsl/tsl'
import type { ZoneLight } from './zone-light'

const CELL = 50

/** 앞, 양옆, 위아래만 있는 단위 상자(벽 쪽 뒷면은 보이지 않는다). x가 앞. */
const unitBox = () => {
  const faces: [number[], number[][]][] = [
    [
      [1, 0, 0],
      [
        [1, 0, 0],
        [1, 1, 0],
        [1, 1, 1],
        [1, 0, 1],
      ],
    ],
    [
      [0, -1, 0],
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
    ],
    [
      [0, 1, 0],
      [
        [1, 1, 0],
        [0, 1, 0],
        [0, 1, 1],
        [1, 1, 1],
      ],
    ],
    [
      [0, 0, 1],
      [
        [0, 0, 1],
        [1, 0, 1],
        [1, 1, 1],
        [0, 1, 1],
      ],
    ],
    [
      [0, 0, -1],
      [
        [0, 1, 0],
        [1, 1, 0],
        [1, 0, 0],
        [0, 0, 0],
      ],
    ],
  ]
  const pos: number[] = []
  const nrm: number[] = []
  const idx: number[] = []
  for (const [n, q] of faces) {
    const s = pos.length / 3
    for (const p of q) {
      pos.push(...p)
      nrm.push(...n)
    }
    idx.push(s, s + 1, s + 2, s, s + 2, s + 3)
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) }
}

/** 가까운 창틀. 원형 582종을 상자 목록으로 풀어 칸(50m)마다 그리기 한 번으로 그린다. */
export class WindowFrames {
  private byCell = new Map<string, number[]>()
  private box = unitBox()
  private material: MeshPhysicalNodeMaterial

  constructor(
    private c: Container,
    light: ZoneLight,
  ) {
    const inst = c.data.f_inst as Float32Array
    for (let i = 0; i < inst.length / 4; i++) {
      const k = `${Math.floor(inst[i * 4] / CELL)}_${Math.floor(-inst[i * 4 + 2] / CELL)}`
      const a = this.byCell.get(k)
      if (a) a.push(i)
      else this.byCell.set(k, [i])
    }
    const m = new MeshPhysicalNodeMaterial()
    m.name = 'zone-frame'
    const at = attribute('iAt', 'vec4')
    const lo = attribute('iLo', 'vec3')
    const size = attribute('iSize', 'vec3')
    // 원본의 부품 좌표(x 앞, y 왼쪽, z 위)를 세로축으로 돌려 three 좌표로 옮긴다
    const turn = (v: N): N =>
      vec3(
        v.x.mul(cos(at.w)).sub(v.y.mul(sin(at.w))),
        v.z,
        v.x
          .mul(sin(at.w))
          .add(v.y.mul(cos(at.w)))
          .negate(),
      )
    m.positionNode = movedPosition(turn(lo.add(positionGeometry.mul(size))).add(at.xyz))
    const world = varying(turn(normalLocal)).normalize()
    m.normalNode = transformNormalToView(world)
    const raw = varying(attribute('iCol', 'vec4')).setInterpolation('flat')
    const color = raw.rgb.mul(raw.rgb).toVar('zFrameColor')
    m.colorNode = color
    m.roughnessNode = float(0.42)
    m.metalnessNode = float(0.25)
    light.apply(m, color, { normal: world })
    this.material = m
  }

  /** front면 앞면과 좌우 옆면만 그린다. 길에서 비스듬히 보면 세로 창틀은 거의 옆면이라, 앞면만 남기면 창살이 사라진다 */
  build(x: number, y: number, front: boolean) {
    const list = this.byCell.get(`${x}_${y}`)
    if (!list) return null
    const d = this.c.data
    const [start, box, proto, inst, col] = [d.f_start, d.f_box, d.f_proto, d.f_inst, d.f_col] as [
      Uint32Array,
      Int16Array,
      Uint16Array,
      Float32Array,
      Uint8Array,
    ]
    let n = 0
    for (const i of list) n += start[proto[i] + 1] - start[proto[i]]
    const at = new Float32Array(n * 4)
    const lo = new Float32Array(n * 3)
    const size = new Float32Array(n * 3)
    const color = new Uint8Array(n * 4)
    let o = 0
    for (const i of list) {
      for (let b = start[proto[i]]; b < start[proto[i] + 1]; b++, o++) {
        for (let k = 0; k < 4; k++) at[o * 4 + k] = inst[i * 4 + k]
        for (let k = 0; k < 3; k++) {
          lo[o * 3 + k] = box[b * 6 + k * 2] / 1000
          size[o * 3 + k] = (box[b * 6 + k * 2 + 1] - box[b * 6 + k * 2]) / 1000
          color[o * 4 + k] = col[i * 3 + k]
        }
      }
    }
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(this.box.pos, 3))
    g.setAttribute('normal', new BufferAttribute(this.box.nrm, 3))
    g.setIndex(new BufferAttribute(front ? this.box.idx.slice(0, 18) : this.box.idx, 1))
    g.setAttribute('iAt', new InstancedBufferAttribute(at, 4))
    g.setAttribute('iLo', new InstancedBufferAttribute(lo, 3))
    g.setAttribute('iSize', new InstancedBufferAttribute(size, 3))
    g.setAttribute('iCol', new InstancedBufferAttribute(color, 4, true))
    g.instanceCount = n
    g.boundingSphere = new Sphere(new Vector3((x + 0.5) * CELL, 25, -(y + 0.5) * CELL), 70)
    const mesh = new Mesh(g, this.material)
    mesh.receiveShadow = true
    return mesh
  }
}
