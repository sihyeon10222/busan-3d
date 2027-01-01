import { DoubleSide, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { float, vec3 } from '../../../shared/tsl/tsl'

export const createWireMaterial = () => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'wire'
  m.colorNode = vec3(0.035, 0.036, 0.038)
  m.roughnessNode = float(0.55)
  return m
}
