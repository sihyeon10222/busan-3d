import { BufferAttribute, BufferGeometry, MeshPhysicalNodeMaterial, type PerspectiveCamera } from 'three/webgpu'
import { applyCityLight } from '../../city'
import { InstanceField, instanceTransform, packTilt, type InstanceBlock } from '../../../shared/scene/instance-field'
import { abs, float, fract, fwidth, length, max, mix, positionGeometry, positionWorld, smoothstep, varying, vec3 } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'

/** 보호판과 그 둘레 경계석의 한 변(m) */
const SIZE = 1.3
/** 이 거리(m)까지만 그린다. 그 밖에서는 보도의 어두운 점으로도 남지 않는다 */
const REACH = 90
/** 보도 면 위로 띄우는 높이(m) */
const LIFT = 0.025

const plate = () => {
  const h = SIZE / 2
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([-h, 0, -h, h, 0, -h, h, 0, h, -h, 0, h]), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3))
  g.setIndex([0, 2, 1, 0, 3, 2])
  return g
}

/** 화강석 테두리 안의 주철 격자와 한가운데의 흙. 무늬는 모두 식으로 그려 그림을 쓰지 않는다. */
const createPitMaterial = () => {
  const m = new MeshPhysicalNodeMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  m.name = 'tree-pit'
  const T = instanceTransform()
  m.positionNode = T.position
  m.normalNode = T.normal
  const p = varying(positionGeometry.xz)
  const square = max(abs(p.x), abs(p.y))
  const r = length(p)
  const aa = max(fwidth(p.x), fwidth(p.y)).add(1e-4).toVar()
  // 가는 홈은 멀어지면 화소보다 좁아 자글거린다. 그때는 홈과 살의 평균색으로 넘어간다
  const fine = smoothstep(0.012, 0.03, aa).oneMinus()
  const slot = smoothstep(0.3, 0.42, abs(fract(r.div(0.075)).sub(0.5)).mul(2))
    .mul(smoothstep(0.02, 0.03, abs(p.x).min(abs(p.y))))
    .toVar()
  const grime = maps.noise.sample(positionWorld.xz.mul(0.9)).x
  const iron = mix(vec3(0.052, 0.047, 0.043), vec3(0.012, 0.011, 0.01), mix(float(0.4), slot, fine)).mul(grime.mul(0.5).add(0.75))
  const soil = vec3(0.06, 0.045, 0.032).mul(grime.add(0.5))
  const stone = vec3(0.33, 0.32, 0.3).mul(grime.mul(0.3).add(0.8))
  const inner = mix(soil, iron, smoothstep(float(0.2).sub(aa), float(0.2).add(aa), r))
  const c = mix(inner, stone, smoothstep(float(SIZE / 2 - 0.11).sub(aa), float(SIZE / 2 - 0.11).add(aa), square)).toVar()
  m.colorNode = c
  m.roughnessNode = float(0.85)
  m.specularIntensityNode = float(0.5)
  applyCityLight(m, c)
  return m
}

/** 가로수 밑동의 보호판 */
export class TreePits {
  private field = new InstanceField([{ name: 'tree-pit', lods: [{ geometry: plate(), until: REACH }] }], createPitMaterial(), 62.5, 0)
  readonly group = this.field.group

  constructor(private groundAt: (x: number, z: number) => number) {}

  add(id: string, trees: { x: number; y: number; z: number; angle: number }[]) {
    const n = trees.length
    if (!n) return
    const b: InstanceBlock = {
      count: n,
      proto: new Uint16Array(n),
      pos: new Float32Array(n * 4),
      scale: new Float32Array(n * 4).fill(1),
      color: new Uint8Array(n * 4).fill(255),
    }
    trees.forEach((t, i) => {
      // 비탈길에서는 판을 길의 기울기에 맞춘다. 수평으로 두면 한쪽이 보도에 묻힌다
      const [c, s] = [Math.cos(t.angle), Math.sin(t.angle)]
      const rise = (dx: number, dz: number) => (this.groundAt(t.x + dx * 2, t.z + dz * 2) - this.groundAt(t.x - dx * 2, t.z - dz * 2)) / 4
      const step = (v: number) => Math.round((Math.atan(Math.max(-0.3, Math.min(0.3, v))) * 180) / Math.PI / 1.5)
      b.pos.set([t.x, t.y + LIFT, t.z, t.angle], i * 4)
      b.scale[i * 4 + 3] = packTilt(step(rise(s, c)), -step(rise(c, -s)))
    })
    this.field.add(id, b)
  }

  remove(id: string) {
    this.field.remove(id)
  }

  update(camera: PerspectiveCamera, quality: number) {
    this.field.distance = quality
    this.field.update(camera)
  }
}
