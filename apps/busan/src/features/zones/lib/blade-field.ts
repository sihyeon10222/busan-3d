import {
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  Sphere,
  Vector3,
  type PerspectiveCamera,
} from 'three/webgpu'
import { bladePatch } from '../../../shared/scene/blade-patch'
import type { LawnMap } from './blade-map'
import { blades, createBladeMaterial, type Ring } from './blade-material'
import { seeded } from './scatter'
import type { ZoneLight } from './zone-light'

/**
 * 겹쳐 심는 네 겹. 가까울수록 작은 조각에 많은 잎을 심고, 잎마다 다른 거리에서 줄어들어 사라지므로 겹이 바뀌는 선이 보이지 않는다.
 * size 조각의 한 변(m), count 조각의 잎 수, joints 잎의 마디 수, from~to 잎이 줄어드는 거리(m)
 */
const RINGS: (Ring & { size: number; count: number; joints: number })[] = [
  { size: 1, count: 4000, joints: 2, from: 2, to: 6.5, tall: 1, wide: 0.0056, px: 0.9 },
  { size: 2, count: 3200, joints: 1, from: 5.5, to: 18, tall: 1.05, wide: 0.0056, px: 1.5 },
  { size: 4, count: 2400, joints: 1, from: 15, to: 34, tall: 1.1, wide: 0.0056, px: 1.65 },
  { size: 8, count: 2200, joints: 1, from: 29, to: 66, tall: 1.2, wide: 0.0056, px: 1.7 },
]
/** 이보다 높이 날면 잎이 화소보다 작다 */
const CEILING = 45

class Layer {
  readonly mesh: Mesh
  private at: InstancedBufferAttribute
  private geo: InstancedBufferGeometry
  private list: { x: number; z: number; d: number }[] = []

  constructor(
    readonly ring: (typeof RINGS)[number],
    i: number,
    private map: LawnMap,
    light: ZoneLight,
  ) {
    this.geo = bladePatch(ring.count, ring.joints, seeded(ring.count, ring.joints, i))
    const room = Math.ceil((Math.PI * (ring.to * 1.5 + ring.size) ** 2) / ring.size ** 2)
    this.at = new InstancedBufferAttribute(new Float32Array(room * 4), 4)
    this.at.setUsage(DynamicDrawUsage)
    this.geo.setAttribute('patchAt', this.at)
    this.mesh = new Mesh(this.geo, createBladeMaterial(map, light, ring))
    this.mesh.name = `zone-blades/${i}`
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    this.mesh.matrixAutoUpdate = false
  }

  fill(eye: Vector3, view: Frustum, reach: number) {
    const { size } = this.ring
    const far = this.ring.to * reach
    const s = new Sphere()
    this.list.length = 0
    if (eye.y < CEILING)
      for (let i = Math.floor((eye.x - far) / size); i <= Math.floor((eye.x + far) / size); i++)
        for (let j = Math.floor((-eye.z - far) / size); j <= Math.floor((-eye.z + far) / size); j++) {
          const [x, y] = [i * size, j * size]
          if (!this.map.planted(x, y, size)) continue
          s.center.set(x + size / 2, this.map.heightAt(x + size / 2, y + size / 2), -y - size / 2)
          s.radius = size * 0.71 + 0.3
          const d = s.center.distanceTo(eye)
          if (d - s.radius < far && view.intersectsSphere(s)) this.list.push({ x, z: -y - size, d })
        }
    // 가까운 조각부터 그려야 뒤의 잎이 깊이에서 걸러진다
    this.list.sort((a, b) => a.d - b.d)
    const n = Math.min(this.list.length, this.at.count)
    for (let k = 0; k < n; k++) {
      const { x, z } = this.list[k]
      this.at.setXYZW(k, x, z, size, Math.floor(seeded(x, z, 5)() * 4))
    }
    this.at.clearUpdateRanges()
    this.at.addUpdateRange(0, n * 4)
    this.at.needsUpdate = n > 0
    this.geo.instanceCount = n
    this.mesh.visible = n > 0
  }
}

/**
 * 카메라 둘레의 잔디를 진짜 풀잎으로 세운다. 자리와 높이는 정점 셰이더가 잔디 그림에서 읽으므로
 * CPU는 화면에 드는 조각의 목록(수백 개)만 적는다. 걸으며 새로 만드는 것이 없어 멈칫하지 않는다.
 */
export class BladeField {
  readonly group = new Group()
  private layers: Layer[]
  private last = new Matrix4()

  constructor(map: LawnMap, light: ZoneLight) {
    this.group.name = 'zone-blades'
    this.layers = RINGS.map((r, i) => new Layer(r, i, map, light))
    this.group.add(...this.layers.map((l) => l.mesh))
  }

  update(camera: PerspectiveCamera, distance: number, height: number) {
    blades.reach.value = distance
    // 화소 하나가 1m 앞에서 덮는 너비. 멀어진 잎을 그만큼 넓혀 화소 사이로 사라지지 않게 한다
    blades.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height
    const m = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (m.equals(this.last)) return
    this.last.copy(m)
    const view = new Frustum().setFromProjectionMatrix(m, camera.coordinateSystem, camera.reversedDepth)
    for (const l of this.layers) l.fill(camera.position, view, distance)
  }
}
