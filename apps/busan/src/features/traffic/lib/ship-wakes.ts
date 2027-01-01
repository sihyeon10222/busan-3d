import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu'
import { applyCityLight } from '../../city'
import { stepBl } from '../../../shared/tsl/math'
import { abs, attribute, float, mix, positionWorld, saturate, uv, varying, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import type { FleetRoutes } from './fleet-routes'

/** 항적 하나를 길이로 나누는 토막 수 */
const PARTS = 16
/** 이보다 먼 배의 항적은 그리지 않는다(m) */
const REACH = 5200

/** 거품의 얼룩 세 겹: 얼룩 하나의 크기(m), 돌린 각(rad), 몫 */
export const FOAM = [
  { size: 2.9, angle: 0.5, share: 0.5 },
  { size: 0.9, angle: 1.3, share: 0.25 },
  { size: 9, angle: 2.2, share: 0.25 },
]
/** 잡음 그림 w 채널의 한 변에 든 얼룩 수(scripts/web/bake_global.py). 넷뿐인 x를 읽으면 11m마다 같은 X 무늬가 항적을 따라 되풀이된다 */
export const FOAM_CELLS = 32

/** 물결 자국의 길이와 폭(m). 큰 배일수록 길지만 배 길이에 비례하지는 않는다 */
const extent = (length: number, speed: number) => {
  const long = Math.min(620, 60 + length * 3.4) * Math.min(1.25, 0.6 + speed * 0.075)
  return { long, wide: long * 0.2 + length * 0.12 }
}

/**
 * 항해하는 배 뒤로 벌어지는 물결 자국. 식은 props의 createWakes(원본 lib_materials.py의 wake)와 같고,
 * 배가 지나온 길을 따라 휘는 띠에 입힌다.
 */
export class ShipWakes {
  readonly mesh: Mesh
  private pos: BufferAttribute
  private power: BufferAttribute
  private left = [0, 0]
  private right = [0, 0]

  constructor(private routes: FleetRoutes) {
    const n = routes.ships.length
    const verts = n * (PARTS + 1) * 2
    this.pos = new BufferAttribute(new Float32Array(verts * 3), 3)
    this.pos.setUsage(DynamicDrawUsage)
    this.power = new BufferAttribute(new Float32Array(verts), 1)
    this.power.setUsage(DynamicDrawUsage)
    const uvs = new Float32Array(verts * 2)
    const normal = new Float32Array(verts * 3).map((_, i) => (i % 3 === 1 ? 1 : 0))
    const index: number[] = []
    for (let i = 0; i < n; i++) {
      const o = i * (PARTS + 1) * 2
      for (let k = 0; k <= PARTS; k++) {
        uvs.set([k / PARTS, 0, k / PARTS, 1], (o + k * 2) * 2)
        if (k < PARTS) index.push(...[0, 1, 3, 0, 3, 2].map((q) => o + k * 2 + q))
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', this.pos)
    g.setAttribute('normal', new BufferAttribute(normal, 3))
    g.setAttribute('uv', new BufferAttribute(uvs, 2))
    g.setAttribute('power', this.power)
    g.setIndex(index)
    g.boundingSphere = new Sphere(new Vector3(), 1e9)
    const m = new MeshStandardNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: 2,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    })
    m.name = 'wake-foam'
    const x = uv().x
    const y = abs(uv().y.sub(0.5)).mul(2)
    const w = positionWorld.xz
    const noise = FOAM.map(({ size, angle, share }): N => {
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      const turned = vec2(w.x.mul(c).sub(w.y.mul(s)), w.x.mul(s).add(w.y.mul(c)))
      return maps.noise.sample(turned.div(size * FOAM_CELLS)).w.mul(share)
    }).reduce((a, b) => a.add(b))
    const edge = stepBl(abs(y.sub(x.mul(0.85).add(0.1))), x.mul(0.12).add(0.07), 0.01)
      .mul(stepBl(x, 1, 0.1))
      .mul(0.8)
    // 뒤꽁무니의 흰 물띠는 배보다 조금 넓게 시작해 길게 남는다
    const core = stepBl(y, x.mul(0.16).add(0.24), 0.06).mul(stepBl(x, 1, 0.12))
    // 배에 가까울수록 거품이 빽빽하고, 멀어지면 매끈한 자국만 남는다
    const broken = mix(float(1), stepBl(noise, 0.34, 0.62), saturate(x.mul(2.4).add(0.35)))
    m.colorNode = vec3(0.8, 0.83, 0.84)
    m.opacityNode = saturate(
      edge
        .add(core)
        .mul(broken)
        .mul(x.oneMinus().pow(1.2))
        .mul(stepBl(x, 0, 0.09)),
    )
      .mul(0.85)
      .mul(varying(attribute('power', 'float')))
    m.roughnessNode = float(0.6)
    applyCityLight(m as never, vec3(0.8, 0.83, 0.84))
    this.mesh = new Mesh(g, m)
    this.mesh.name = 'wakes'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
    this.mesh.receiveShadow = true
  }

  update(eye: Vector3) {
    const p = this.pos.array as Float32Array
    const power = this.power.array as Float32Array
    const here = [0, 0]
    let any = false
    this.routes.ships.forEach((ship, i) => {
      const o = i * (PARTS + 1) * 2
      this.routes.behind(i, 0, here)
      const d = Math.hypot(here[0] - eye.x, eye.y, here[1] - eye.z)
      const fade = Math.min(1, Math.max(0, (REACH - d) / 900)) * this.routes.rate(i)
      if (fade <= 0 && power[o] === 0) return
      any = true
      const { long, wide } = extent(ship.length, ship.speed)
      for (let k = 0; k <= PARTS; k++) {
        // 물결은 뱃머리에서 갈라지기 시작한다
        const s = (k / PARTS) * long - ship.length * 0.34
        this.routes.behind(i, s - 6, this.left)
        this.routes.behind(i, s + 6, this.right)
        const dx = this.left[0] - this.right[0]
        const dz = this.left[1] - this.right[1]
        const l = Math.hypot(dx, dz) || 1
        const cx = (this.left[0] + this.right[0]) / 2
        const cz = (this.left[1] + this.right[1]) / 2
        const v = (o + k * 2) * 3
        p[v] = cx - (dz / l) * wide
        p[v + 1] = 0.22
        p[v + 2] = cz + (dx / l) * wide
        p[v + 3] = cx + (dz / l) * wide
        p[v + 4] = 0.22
        p[v + 5] = cz - (dx / l) * wide
        power[o + k * 2] = power[o + k * 2 + 1] = fade
      }
    })
    this.mesh.visible = any
    if (!any) return
    this.pos.needsUpdate = true
    this.power.needsUpdate = true
  }
}
