import { Node, type NodeBuilder, type Texture } from 'three/webgpu'
import { topsShare, townMirror } from './town-mirror'
import { cityMirror } from './town-skyline'
import { Fn, If, cameraPosition, float, mix, normalWorld, normalWorldGeometry, positionWorld, reflect, vec3, type N } from './tsl'

interface Mirror {
  /** 거울 면의 법선(세계 좌표). 주면 재질의 거칠기와 상관없이 이 면의 거울 방향을 읽는다 */
  normal: N
  /** 거울의 거칠기 */
  roughness: N
}

/**
 * 장면의 환경광을 그대로 쓰되, 유리의 몫만큼은 거울에 비친 것(하늘, 맞은편 건물과 산, 내려다본 땅)으로 바꾸는 환경 노드(m.envNode에 넣는다).
 * share = 바꿀 몫(0~1). 유리가 아닌 화소는 0이어야 셈을 건너뛴다.
 * mirror를 주면 도시 어디서나 비춘다: 구역 둘레는 정밀한 높이 그림을, 그 밖은 도시 전체 높이 지도를 걷고 경계에서 섞는다(topsShare).
 * 벽과 유리가 한 화소에 섞이는 먼 거리에서도 유리의 몫은 거울 반사로 남는다(재질의 섞인 거칠기로 뭉개지지 않는다).
 * mirror를 주지 않으면 높이 그림이 있는 자리에서만 바꾼다(share에 topsShare를 곱해 넘긴다).
 */
export class TownGlassNode extends Node {
  static get type() {
    return 'TownGlassNode'
  }

  constructor(
    private readonly share: N,
    private readonly mirror?: Mirror,
    /** 확산으로 받는 하늘빛에 곱하는 색(town-shade.ts) */
    private readonly tone?: N,
  ) {
    super('vec3')
  }

  override setup(builder: NodeBuilder) {
    const scene = (builder as unknown as { environmentNode: (Node & { map?: Texture }) | null }).environmentNode
    const { getUV, getTextureLevel } = (builder as unknown as { context: { getUV(n: unknown, b: unknown): N; getTextureLevel(n: unknown): N } }).context
    const dir = getUV(this, builder)
    if (!scene) return vec3(0)
    const map = scene.map
    if (dir === normalWorld && this.tone) return vec3(scene as unknown as N).mul(this.tone)
    if (dir === normalWorld || !map) return scene as unknown as N
    const mirror = this.mirror
    return Fn(() => {
      const out = vec3(scene as unknown as N).toVar()
      // 갈라지기 전에 구해 둔다. 가지 안에서 처음 계산되면 바깥의 같은 값이 빈다
      const d = vec3(mirror ? reflect(positionWorld.sub(cameraPosition).normalize(), mirror.normal) : dir).toVar()
      const level = float(mirror ? mirror.roughness : getTextureLevel(this)).toVar()
      const n = vec3(normalWorldGeometry).toVar()
      const k = float(this.share).toVar()
      If(k.greaterThan(0.01), () => {
        if (!mirror) {
          out.assign(mix(out, townMirror(map, d, level, n, float(1)), k))
          return
        }
        const seen = vec3(0).toVar()
        const near = topsShare(positionWorld.xz).toVar()
        If(near.greaterThan(0.01), () => void seen.addAssign(townMirror(map, d, level, n, float(1)).mul(near)))
        If(near.lessThan(0.99), () => void seen.addAssign(cityMirror(map, d, level, n).mul(near.oneMinus())))
        out.assign(mix(out, seen, k))
      })
      return out
    })()
  }
}
