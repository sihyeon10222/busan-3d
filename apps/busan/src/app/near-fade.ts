import type { NodeMaterial, Object3D, Mesh, Vector3 } from 'three/webgpu'
import { Vector3 as V3 } from 'three/webgpu'
import { positionWorld, screenCoordinate, uniform, vec2, type N } from '../shared/tsl/tsl'

/** 이 거리(m) 안에서 옅어지기 시작해 GONE 안에서는 모두 사라진다 */
const START = 1.25
const GONE = 0.55
/** 걷지 않을 때의 눈. 어느 화소와도 가깝지 않다 */
const AWAY = 1e7

/** 살필 묶음(장면 바로 밑의 이름). 나무의 묶음과 켜기를 기다리는 구역은 이름이 없다 */
const GROUPS = /^(|props|traffic|zone-.*)$/
/** 형상으로 그리는 가까운 나무의 재질(features/vegetation). 잎을 가르는 maskNode를 이미 쓴다 */
const TREE = 'tree'
/** 구역의 부품 가운데 옅게 할 재질. 구역의 벽과 간판, 바닥은 그대로 둔다 */
const ZONE_PARTS = /^zone-(prop|car|leaf|grove).*frame$/

/**
 * 걷는 동안 카메라 1m 안의 나무와 차, 거리의 물건을 성기게 지운다. 부딪히지 않고 지나가는 것들이라, 그대로 두면 잎이나 차 옆면이 화면을 덮는다.
 * 재질의 maskNode에 넣는다. 셰이더가 만들어지기 전에 넣어야 해서 그리기 전에 새 재질을 찾아 단다.
 */
export class NearFade {
  private readonly eye = uniform(new V3(AWAY, AWAY, AWAY))
  private readonly done = new WeakSet<object>()
  private readonly mask

  /** all = 잎이 아닌 것(차, 물건, 줄기)도 옅게 한다. 불투명한 재질에 화소를 버리는 일이 더해져 넉넉한 기기에서만 켠다 */
  constructor(private all: boolean) {
    // 이웃 화소가 고르게 섞여 시간 누적이 부드러운 반투명으로 바꾼다(Jimenez의 gradient noise)
    const noise = screenCoordinate.xy.dot(vec2(0.06711056, 0.00583715)).fract().mul(52.9829189).fract()
    const far = positionWorld
      .distance(this.eye)
      .sub(GONE)
      .div(START - GONE)
    this.mask = far.greaterThan(noise)
  }

  update(scene: Object3D, eye: Vector3 | null) {
    if (eye) this.eye.value.copy(eye)
    else this.eye.value.setScalar(AWAY)
    for (const root of scene.children) if (GROUPS.test(root.name)) root.traverse((o) => this.dress(o as Mesh))
  }

  private dress(m: Mesh) {
    if (!m.isMesh || this.done.has(m.material)) return
    this.done.add(m.material)
    const material = m.material as NodeMaterial
    // 이미 옅은 것(얼룩, 불빛)은 그대로 둔다
    if (!material.isNodeMaterial || material.transparent) return
    if (material.name === TREE) material.maskNode = (material.maskNode as N).and(this.mask)
    else if (material.maskNode) return
    else if (
      ZONE_PARTS.test(material.name) ? this.all || material.alphaTestNode : this.all && !!(m.geometry.getAttribute('iPos') ?? m.geometry.getAttribute('iNow'))
    )
      this.punch(material)
  }

  /**
   * maskNode를 달면 three r188이 그 재질만의 그림자 셰이더를 새로 조립해(Renderer._getShadowNodes) 구역을 켤 때 0.5초씩 멈췄다.
   * 화면에 그리는 셰이더에만 들어가게 색을 정하는 자리에 끼워 넣는다.
   */
  private punch(material: NodeMaterial) {
    const paint = material.setupDiffuseColor.bind(material)
    const key = material.customProgramCacheKey.bind(material)
    material.setupDiffuseColor = (builder) => {
      this.mask.not().discard()
      return paint(builder)
    }
    material.customProgramCacheKey = () => `${key()}near`
  }
}
