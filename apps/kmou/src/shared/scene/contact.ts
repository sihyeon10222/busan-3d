import { MeshBasicNodeMaterial, PlaneGeometry, type BufferGeometry } from 'three/webgpu'
import { instanceTransform } from './instance-field'
import { movingTransform } from './moving-batch'
import { smoothstep, step, uv, vec2, vec3 } from '../tsl/tsl'

/** 맞닿은 그늘을 그리는 거리(m) */
export const CONTACT_UNTIL = 130
/** 차체 밖으로 번지는 폭(m) */
const SPILL = 0.45

/** 차체 바닥만 한 판. 바깥으로 번질 폭을 더한다 */
export const contactPlane = (car: BufferGeometry) => {
  car.computeBoundingBox()
  const b = car.boundingBox!
  const g = new PlaneGeometry(b.max.x - b.min.x + SPILL * 2, b.max.z - b.min.z + SPILL * 2)
  return g.rotateX(-Math.PI / 2).translate((b.min.x + b.max.x) / 2, 0.025, (b.min.z + b.max.z) / 2)
}

/** 사람의 발밑 */
export const contactSpot = (size: number) => new PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(0, 0.02, 0)

/**
 * 땅에 맞닿은 것 밑의 그늘. 바짝 붙은 차체와 신발 밑으로는 볕도 하늘빛도 들지 않아 늘 가장 어두운데, 화면 가림(AO)은 몇 m만 떨어져도 옅어지고
 * 해의 그림자는 그늘 속에 없다. 그러면 차와 사람이 땅에 떠 보인다. 모든 화질에서 싸게 그린다.
 * moving이면 넷째 색 값이 나와 있는 정도(0~1)다(멈춤등이 켜진 차는 2를 더한 값)
 */
export const createContactMaterial = (moving: boolean, strength = 0.72, soft = [0.72, 0.5]) => {
  const m = new MeshBasicNodeMaterial()
  m.name = moving ? 'moving-contact-ground' : 'contact-ground'
  m.transparent = true
  m.depthWrite = false
  m.polygonOffset = true
  m.polygonOffsetFactor = -2
  m.polygonOffsetUnits = -8
  const t = moving ? movingTransform() : instanceTransform()
  m.positionNode = t.position
  const q = uv().sub(0.5).abs().mul(2)
  const edge = smoothstep(vec2(soft[0], soft[1]), vec2(1), q).oneMinus()
  const here = 'tint' in t ? t.tint.a.sub(step(1.5, t.tint.a).mul(2)) : 1
  m.colorNode = vec3(0)
  m.opacityNode = edge.x.mul(edge.y).mul(strength).mul(here)
  return m
}
