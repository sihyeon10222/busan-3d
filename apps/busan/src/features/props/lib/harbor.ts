import { BufferAttribute, BufferGeometry, Mesh, MeshStandardNodeMaterial, type Material } from 'three/webgpu'
import { blocksClearing, type Clearing } from '../../../shared/lib/feature'
import { applyCityLight } from '../../city'
import type { Container } from '../../../shared/lib/container'
import { InstanceField, NO_TILT, type InstanceBlock } from '../../../shared/scene/instance-field'
import { stepBl } from '../../../shared/tsl/math'
import { abs, float, positionWorld, saturate, uv, vec3 } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { toProto } from './draw-distance'
import type { PropAssets } from './prop-assets'
import { FLAG } from './prop-material'
import { emptyBlock } from './tile-points'

/** 길이가 수십 m를 넘는 것. 나머지(어선, 요트, 예인선, 바지선)는 보통 부품처럼 다룬다 */
const GIANTS = ['container_ship', 'cargo_ship', 'passenger_ship', 'sts_crane', 'gantry_crane', 'jib_crane']

/** 감출 자리 [동, 북, 반지름] */
type Berth = [number, number, number]

/** 배와 크레인. 2,200개뿐이라 타일 단계와 상관없이 늘 들고 있는다. */
export class Harbor {
  readonly fields: InstanceField[]
  private groups: string[][]
  private kinds: string[]
  private moving = true
  private open = false
  /** 여러 구역이 함께 감춰도 서로의 것을 되돌리지 않게 자리마다 따로 적는다 */
  private hidden = new Map<string, Berth>()

  constructor(
    assets: PropAssets,
    private bin: Container,
    material: Material,
    private clearings: Clearing[],
  ) {
    this.kinds = bin.head.kinds as string[]
    this.groups = [this.kinds.filter((k) => GIANTS.includes(k)), this.kinds.filter((k) => !GIANTS.includes(k))]
    this.fields = this.groups.map((g, i) => {
      const f = new InstanceField(
        g.map((k) => toProto(assets, k)),
        material,
        i ? 125 : 250,
      )
      f.group.name = i ? 'boats' : 'giants'
      f.group.userData.hide = (list: Berth[], on = true) => this.hide(list, on)
      return f
    })
    this.show(true)
  }

  get instances() {
    return this.fields.reduce((n, f) => n + f.instances, 0)
  }

  /** moving = 항해 중인 배도 그릴지. 움직이는 배를 다른 기능이 맡으면 끈다. */
  show(moving: boolean, open = this.open) {
    this.moving = moving
    this.open = open
    const p = this.bin.data.s_pos as Float32Array
    const s = this.bin.data.s_scl as Float32Array
    const c = this.bin.data.s_col as Uint8Array
    const cranes = this.kinds.map((k) => k.endsWith('crane'))
    // 컨테이너 부두만 밤새 투광등이 켜진다. 조선소의 크레인까지 밝히면 어두운 물가에 형광빛 기둥으로 뜬다
    const floodlit = this.kinds.map((k) => k === 'sts_crane' || k === 'gantry_crane')
    const berths = [...this.hidden.values()]
    const gone = (i: number) => !cranes[s[i * 4 + 3]] && berths.some(([x, y, r]) => Math.hypot(p[i * 4] - x, -p[i * 4 + 2] - y) < r)
    this.fields.forEach((field, g) => {
      const at = this.kinds.map((k) => this.groups[g].indexOf(k))
      const pick: number[] = []
      for (let i = 0; i < p.length / 4; i++)
        if (at[s[i * 4 + 3]] >= 0 && (moving || !c[i * 4 + 3]) && !gone(i) && !(open && blocksClearing(this.clearings, p[i * 4], p[i * 4 + 2], 12)))
          pick.push(i)
      const b: InstanceBlock = emptyBlock(pick.length)
      pick.forEach((i, j) => {
        b.proto[j] = at[s[i * 4 + 3]]
        b.pos.set(p.subarray(i * 4, i * 4 + 4), j * 4)
        b.scale.set([s[i * 4], s[i * 4 + 1], s[i * 4 + 2], NO_TILT], j * 4)
        b.color.set(c.subarray(i * 4, i * 4 + 3), j * 4)
        if (floodlit[s[i * 4 + 3]]) b.color[j * 4 + 3] = FLAG.yard
      })
      field.add('harbor', b)
    })
  }

  /**
   * 이 자리에 댄 배를 감추거나 되돌린다(크레인은 둔다). 구역이 제 배를 세우거나 시야를 비울 때 쓴다. 기능끼리 import하지 않으므로 묶음의
   * userData.hide로도 내놓는다: scene.getObjectByName('giants')?.userData.hide([[-2440, -330, 60]], true)
   */
  hide(list: Berth[], on = true) {
    for (const b of list) {
      if (on) this.hidden.set(b.join(), b)
      else this.hidden.delete(b.join())
    }
    this.show(this.moving)
  }

  /** 다리를 올려다보는 화각에 서 있는 동안만 그 앞의 배와 크레인을 치운다. 하늘에서는 항만이 비어 보이면 안 된다 */
  clear(open: boolean) {
    if (open !== this.open) this.show(this.moving, open)
  }
}

/**
 * 항해 중인 배 뒤로 벌어지는 물결 자국. lib_materials.py의 wake() 식이다.
 * 원본 렌더에서는 메시에 uv가 없어 보이지 않으므로, 식의 세기를 그대로 쓰지 않고 배 가까이에만 옅게 남긴다.
 */
export const createWakes = (bin: Container) => {
  const p = bin.data.w_pos as Float32Array
  const s = bin.data.w_scl as Float32Array
  const n = p.length / 4
  const P = new Float32Array(n * 12)
  const U = new Float32Array(n * 8)
  const idx: number[] = []
  for (let i = 0; i < n; i++) {
    const [x, , z, rot] = p.subarray(i * 4, i * 4 + 4)
    const c = Math.cos(rot)
    const t = Math.sin(rot)
    // 앞이 +x인 원형에서 배 자리(0)부터 뒤(-1)까지
    ;[
      [0, -0.5],
      [0, 0.5],
      [-1, 0.5],
      [-1, -0.5],
    ].forEach(([a, b], k) => {
      const lx = a * s[i * 2]
      const ly = b * s[i * 2 + 1]
      P.set([x + c * lx - t * ly, 0.2, z - (t * lx + c * ly)], (i * 4 + k) * 3)
      U.set([-a, b + 0.5], (i * 4 + k) * 2)
    })
    idx.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k))
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(P, 3))
  g.setAttribute(
    'normal',
    new BufferAttribute(
      new Float32Array(n * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  )
  g.setAttribute('uv', new BufferAttribute(U, 2))
  g.setIndex(idx)
  const m = new MeshStandardNodeMaterial()
  m.name = 'wake'
  m.transparent = true
  m.depthWrite = false
  const x = uv().x
  const y = abs(uv().y.sub(0.5)).mul(2)
  const w = positionWorld.xz
  const noise = maps.noise
    .sample(w.mul(0.35 / 4))
    .x.mul(0.6)
    .add(maps.noise.sample(w.mul(1.1 / 4)).y.mul(0.4))
  const edge = stepBl(abs(y.sub(x.mul(0.85).add(0.1))), 0.16, 0.02)
    .mul(stepBl(x, 1, 0.1))
    .mul(0.7)
  const core = stepBl(y, x.mul(0.1).add(0.22), 0.02).mul(stepBl(x, 0.95, 0))
  const foam = vec3(0.72, 0.75, 0.76)
  m.colorNode = foam
  m.opacityNode = saturate(
    edge
      .add(core)
      .mul(stepBl(noise, 0.36, 0.62))
      .mul(x.oneMinus().pow(3)),
  ).mul(0.42)
  m.roughnessNode = float(0.6)
  applyCityLight(m as never, foam)
  const mesh = new Mesh(g, m)
  mesh.name = 'wakes'
  mesh.renderOrder = 6
  mesh.receiveShadow = true
  return mesh
}
