import { Node, type NodeBuilder } from 'three/webgpu'
import { float, max, mix, normalWorld, uniform, vec3, type N } from './tsl'
import { streetLevel } from './town-tint'
import { world } from './world'

/**
 * 그늘진 벽과 길의 푸른 기를 더는 스위치(0이면 장면의 하늘빛 그대로).
 * 사진의 그늘진 길은 B/R 1.0~1.7(가운데 1.25)인데 우리는 1.9를 넘는 자리가 있다
 */
export const shadeWarmth = uniform(1)

/** 하늘빛에 곱하는 색. 파랑을 덜어 붉은 쪽에 준다. 더 덜면 그늘이 누런 풀빛으로 넘어간다 */
export const SHADE_TONE = { wall: [1.09, 0.985, 0.87], road: [1.1, 0.985, 0.82] } as const

/** 낮의 눈높이에만 건다(하늘에서 본 그늘의 색은 이미 사진과 맞다). 해질녘의 푸른 그늘과 밤의 달빛은 사진도 푸르다 */
export const shadeTone = (of: keyof typeof SHADE_TONE): N =>
  mix(
    vec3(1),
    vec3(...SHADE_TONE[of]),
    shadeWarmth
      .mul(streetLevel())
      .mul(max(world.daylight.min(1), 0))
      .mul(float(world.night).oneMinus()),
  )

/** 장면의 하늘빛을 그대로 쓰되 그늘의 색만 누그러뜨리는 환경 노드(m.envNode에 넣는다). 길은 거친 반사도 확산과 다름없어 함께 건다 */
export class TownShadeNode extends Node {
  static get type() {
    return 'TownShadeNode'
  }

  constructor(private readonly of: keyof typeof SHADE_TONE) {
    super('vec3')
  }

  override setup(builder: NodeBuilder) {
    const scene = (builder as unknown as { environmentNode: Node | null }).environmentNode
    const { getUV } = (builder as unknown as { context: { getUV(n: unknown, b: unknown): N } }).context
    if (!scene) return vec3(0)
    const light = vec3(scene as unknown as N)
    return this.of === 'road' || getUV(this, builder) === normalWorld ? light.mul(shadeTone(this.of)) : light
  }
}
