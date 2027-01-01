import {
  AdditiveBlending,
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  Sphere,
  Vector3,
} from 'three/webgpu'
import { positionPrevious } from 'three/tsl'
import { Fn, attribute, cameraViewMatrix, exp, float, max, mix, select, smoothstep, uv, varying, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { lampsOn } from '../../../shared/tsl/world'
import { nits } from './night-light'
import { screenScale } from './screen-scale'

/** x, y, z, 종류, 모델 이름 */
export type LightPoint = [number, number, number, 'lamp' | 'red' | 'beacon', string]

/** 종류마다의 [색, 휘도(nit), 빛무리 반지름(m)]. 측정값이 아니라 연출이다 */
const LOOK: Record<LightPoint[3], { color: [number, number, number]; nit: number; radius: number }> = {
  lamp: { color: [1, 0.8, 0.52], nit: 620, radius: 1 },
  red: { color: [1, 0.05, 0.02], nit: 1200, radius: 2.2 },
  beacon: { color: [1, 0.95, 0.82], nit: 5000, radius: 5 },
}

/**
 * 다리 가로등, 주탑의 항공 장애등, 등대 불빛. 등갓은 몇백 m만 떨어져도 화소보다 작아 사라지므로 빛무리를 따로 그린다.
 * 항상 두 화소 넘게 그리되, 넓힌 만큼 옅게 해 거리에 따라 자연스럽게 작아진다.
 */
export const createLightPoints = (points: LightPoint[], clock: N) => {
  const g = new InstancedBufferGeometry()
  const quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0])
  g.setAttribute('position', new BufferAttribute(quad, 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
  g.setIndex([0, 1, 2, 0, 2, 3])
  const at = new Float32Array(points.length * 4)
  const look = new Float32Array(points.length * 4)
  points.forEach((p, i) => {
    const q = LOOK[p[3]]
    at.set([p[0], p[1], p[2], q.radius], i * 4)
    look.set([...q.color.map((c) => c * nits(q.nit)), p[3] === 'lamp' ? 0 : p[3] === 'red' ? 1 : 2], i * 4)
  })
  g.setAttribute('iAt', new InstancedBufferAttribute(at, 4))
  g.setAttribute('iLook', new InstancedBufferAttribute(look, 4))
  g.instanceCount = points.length
  g.boundingSphere = new Sphere(new Vector3(), 1e9)

  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending })
  m.name = 'landmark-lights'
  const iAt = attribute('iAt', 'vec4')
  const iLook = attribute('iLook', 'vec4')
  const corner = attribute('position', 'vec3')
  const dist = iAt.xyz.sub(screenScale.eye).length()
  const radius = max(iAt.w, dist.mul(screenScale.pixel).mul(1.4))
  const right = vec3(cameraViewMatrix[0].x, cameraViewMatrix[1].x, cameraViewMatrix[2].x)
  const up = vec3(cameraViewMatrix[0].y, cameraViewMatrix[1].y, cameraViewMatrix[2].y)
  m.positionNode = Fn(() => {
    const p = iAt.xyz
      .add(right.mul(corner.x.mul(radius)))
      .add(up.mul(corner.y.mul(radius)))
      .toVar()
    ;(positionPrevious as N).assign(p)
    return p
  })()
  // 항공 장애등은 천천히 깜박이고 등대는 18초에 세 번 번쩍인다
  const blink = smoothstep(-0.2, 0.5, clock.mul(2.4).sin())
  const phase = clock.mod(18)
  const flash = exp(phase.sub(1).pow(2).mul(-14))
    .add(exp(phase.sub(3.4).pow(2).mul(-14)))
    .add(exp(phase.sub(5.8).pow(2).mul(-14)))
  const pulse = select(iLook.w.lessThan(0.5), float(1), select(iLook.w.lessThan(1.5), blink, flash.add(0.06)))
  // 두 화소로 넓힌 등은 넓이만큼 어둡게 하되, 눈에 번져 보이는 몫을 남긴다
  const dim = mix(float(1), iAt.w.div(radius).pow(1.3), 0.94)
  const color = varying(iLook.xyz.mul(pulse).mul(dim))
  const r = uv().sub(0.5).length().mul(2)
  const glow = exp(r.mul(r).mul(-14)).mul(0.8).add(r.oneMinus().max(0).pow(3).mul(0.2))
  m.colorNode = vec4(color.mul(glow).mul(lampsOn), 1)
  const mesh = new Mesh(g, m)
  mesh.name = 'landmark-lights'
  mesh.frustumCulled = false
  mesh.renderOrder = 30
  return mesh
}
