import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshPhysicalNodeMaterial, Sphere, Vector3 } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { stepBl } from '../../../shared/tsl/math'
import { abs, attribute, float, mix, positionWorld, saturate, uv, varying, vec2, vec3 } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import type { Route } from './fleet-routes'

/** 항적 하나를 길이로 나누는 토막 수 */
const PARTS = 18
/** 이보다 먼 배의 항적은 그리지 않는다(m) */
const REACH = 4200

/** 물결 자국의 길이와 폭(m). 큰 배일수록 길지만 배 길이에 비례하지는 않는다 */
const extent = (length: number, speed: number) => {
  const long = Math.min(620, 60 + length * 3.4) * Math.min(1.25, 0.6 + speed * 0.075)
  return { long, wide: long * 0.2 + length * 0.12 }
}

/**
 * 가는 배 뒤로 벌어지는 물결 자국. 배가 지나온 길을 따라 휘는 띠에 갈매기 모양 물결과 흰 물띠를 그린다.
 * 부산 3D의 항적(web/src/features/traffic/lib/ship-wakes.ts)을 옮겼다.
 */
export class Wakes {
  readonly mesh: Mesh
  private pos: BufferAttribute
  private power: BufferAttribute

  constructor(
    ctx: CampusContext,
    private routes: Route[],
  ) {
    const verts = routes.length * (PARTS + 1) * 2
    this.pos = new BufferAttribute(new Float32Array(verts * 3), 3)
    this.pos.setUsage(DynamicDrawUsage)
    this.power = new BufferAttribute(new Float32Array(verts), 1)
    this.power.setUsage(DynamicDrawUsage)
    const uvs = new Float32Array(verts * 2)
    const index: number[] = []
    routes.forEach((_, i) => {
      const o = i * (PARTS + 1) * 2
      for (let k = 0; k <= PARTS; k++) {
        uvs.set([k / PARTS, 0, k / PARTS, 1], (o + k * 2) * 2)
        if (k < PARTS) index.push(...[0, 1, 3, 0, 3, 2].map((q) => o + k * 2 + q))
      }
    })
    const g = new BufferGeometry()
    g.setAttribute('position', this.pos)
    g.setAttribute(
      'normal',
      new BufferAttribute(
        new Float32Array(verts * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    )
    g.setAttribute('uv', new BufferAttribute(uvs, 2))
    g.setAttribute('power', this.power)
    g.setIndex(index)
    g.boundingSphere = new Sphere(new Vector3(), 1e9)
    const m = new MeshPhysicalNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: 2,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    })
    // 이름에 foam이 있으면 바다가 물에 비추지 않는다
    m.name = 'life-wake-foam'
    const x = uv().x
    const y = abs(uv().y.sub(0.5)).mul(2)
    const w = positionWorld.xz
    const noise = maps.noise
      .sample(w.mul(0.35 / 4))
      .x.mul(0.6)
      .add(maps.noise.sample(w.mul(1.1 / 4)).y.mul(0.25))
      .add(maps.noise.sample(w.mul(1.3)).z.mul(0.15))
    const edge = stepBl(abs(y.sub(x.mul(0.85).add(0.1))), x.mul(0.12).add(0.07), 0.01)
      .mul(stepBl(x, 1, 0.1))
      .mul(0.8)
    // 뒤꽁무니의 흰 물띠는 배보다 조금 넓게 시작해 길게 남는다
    const core = stepBl(y, x.mul(0.16).add(0.24), 0.06).mul(stepBl(x, 1, 0.12))
    // 배에 가까울수록 거품이 빽빽하고, 멀어지면 매끈한 자국만 남는다
    const broken = mix(float(1), stepBl(noise, 0.34, 0.62), saturate(x.mul(2.4).add(0.35)))
    m.colorNode = vec3(0.72, 0.76, 0.78)
    m.opacityNode = saturate(
      edge
        .add(core)
        .mul(broken)
        .mul(x.oneMinus().pow(1.2))
        .mul(stepBl(x, 0, 0.09)),
    )
      .mul(0.8)
      .mul(varying(attribute('power', 'float')))
    m.roughnessNode = float(0.7)
    m.envNode = ctx.skyLight(vec2(1)) as never
    this.mesh = new Mesh(g, m)
    this.mesh.name = 'life-wakes'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
    this.mesh.receiveShadow = true
  }

  update(eye: Vector3) {
    const p = this.pos.array as Float32Array
    const power = this.power.array as Float32Array
    const here = [0, 0]
    const near = [0, 0]
    const far = [0, 0]
    let any = false
    this.routes.forEach((r, i) => {
      const o = i * (PARTS + 1) * 2
      r.place(0, here)
      const d = Math.hypot(here[0] - eye.x, eye.y, here[1] - eye.z)
      const show = Math.min(1, Math.max(0, (REACH - d) / 900)) * r.presence()
      if (show <= 0 && power[o] === 0) return
      any ||= show > 0
      const { length, speed } = r.info
      const { long, wide } = extent(length, speed)
      for (let k = 0; k <= PARTS; k++) {
        // 물결은 뱃머리에서 갈라지기 시작한다
        const s = (k / PARTS) * long - length * 0.34
        r.place(6 - s, near)
        r.place(-6 - s, far)
        const dx = near[0] - far[0]
        const dz = near[1] - far[1]
        const l = Math.hypot(dx, dz) || 1
        const cx = (near[0] + far[0]) / 2
        const cz = (near[1] + far[1]) / 2
        const v = (o + k * 2) * 3
        p[v] = cx - (dz / l) * wide
        p[v + 1] = 0.22
        p[v + 2] = cz + (dx / l) * wide
        p[v + 3] = cx + (dz / l) * wide
        p[v + 4] = 0.22
        p[v + 5] = cz - (dx / l) * wide
        power[o + k * 2] = power[o + k * 2 + 1] = show
      }
    })
    this.mesh.visible = any
    if (!any) return
    this.pos.needsUpdate = true
    this.power.needsUpdate = true
  }
}
