import { PhysicalLightingModel, type MeshPhysicalNodeMaterial, type NodeBuilder } from 'three/webgpu'
import { normalView, positionViewDirection, reflect, smoothstep, type N } from '../../../shared/tsl/tsl'

/** 해가 비친 자리에서 이만큼(도) 벗어나면 번쩍임이 사그라든다. 해의 반지름은 0.27도다. 넓히면 창에 흰 공이 떠 있는 것처럼 보인다 */
const GLINT = { full: 0.1, gone: 0.5 } as const
const cosine = (deg: number) => Math.cos((deg * Math.PI) / 180)

/**
 * 매끈한 유리의 해 반사. three의 반사는 아주 매끈한 면에서도 꼬리가 몇 도까지 남아, 해를 등진 화각에서는 건물의 창이 통째로 흰 판이 된다.
 * 원본(거칠기 0.012)에서는 해가 비친 한두 칸만 번쩍인다.
 */
class GlassLighting extends PhysicalLightingModel {
  override direct(input: Parameters<PhysicalLightingModel['direct']>[0], builder: NodeBuilder) {
    const { lightDirection, reflectedLight } = input as unknown as { lightDirection: N; reflectedLight: { directSpecular: N } }
    const spec = reflectedLight.directSpecular
    const before = spec.toVar()
    super.direct(input, builder)
    const off = reflect(positionViewDirection.negate(), normalView).dot(lightDirection)
    spec.assign(before.add(spec.sub(before).mul(smoothstep(cosine(GLINT.gone), cosine(GLINT.full), off))))
  }
}

export const narrowGlint = (m: MeshPhysicalNodeMaterial) => {
  m.setupLightingModel = () => new GlassLighting() as never
}
