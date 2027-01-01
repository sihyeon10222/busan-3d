import { Node, type NodeBuilder, type Scene, type Texture } from 'three/webgpu'
import { hash3, lum } from '../../../shared/tsl/math'
import { STREET } from '../../../shared/tsl/town-reach'
import { Fn, atan, float, floor, mix, normalWorld, pmremTexture, smoothstep, uint, uvec3, varying, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { skyBands, world } from '../../../shared/tsl/world'

/** 차 한 대의 둘레를 나누는 집의 수 */
const HOUSES = 11
/** 낮의 확산 하늘빛에 곱하는 색 */
const SHADED = [1.4, 1.3, 1.12] as const

type Context = { getUV(n: unknown, b: unknown): N; getTextureLevel(n: unknown): N }

/**
 * 차가 비추는 둘레. 하늘 그림만 비추면 골목의 차도 옆구리에 지평선이 훤히 비쳐 종이처럼 뜬다.
 * 확산은 도시의 하늘빛 노드를 그대로 쓰고, 반사만 건물 띠와 노면으로 가린다.
 */
export class CarSkyNode extends Node {
  static get type() {
    return 'CarSkyNode'
  }

  private air: N = null

  /** at = 차의 자리(세계 좌표), glass = 유리의 몫(0~1) */
  constructor(
    private scene: Scene,
    private at: N,
    private glass: N = float(0),
  ) {
    super('vec3')
  }

  /**
   * 둘레의 평균 하늘빛(rgb)과 하늘이 트인 정도(a). 차 한 대 안에서는 거의 같으므로 정점에서 구한다.
   * 화소마다 구하면 반사 두 겹이 그림을 열 장 넘게 더 읽는다.
   */
  private around(map: Texture): N {
    this.air ??= varying(
      Fn(() => {
        const b = skyBands(this.at.add(vec3(0, 1, 0))).toVar()
        const open = mix(b.x, b.y, 0.6).toVar()
        // a = 둘레 지붕 선의 기울기(높이 / 수평 거리). 유리창이 길 건너를 비추는 어림(town-reach.ts의 STREET)과 같은 식이다
        const rise = b.x.oneMinus().mul(STREET.low).add(b.y.oneMinus().mul(STREET.high))
        return vec4(pmremTexture(map, vec3(0, 1, 0), float(1)).mul(open.mul(0.85).add(0.06)), rise)
      })(),
    )
    return this.air
  }

  override setup(builder: NodeBuilder) {
    const { getUV, getTextureLevel } = (builder as unknown as { context: Context }).context
    const sky = this.scene.environmentNode as unknown as (Node & { map: Texture }) | null
    if (!sky) return vec3(0)
    const dir = getUV(this, builder)
    // 그늘진 뒷면도 도장의 색이 남게 확산의 하늘빛을 더 준다. 차는 둘레의 밝은 노면에서 되비친 빛을 가까이서 받는다
    if (dir === normalWorld) return (sky as unknown as { setup(b: NodeBuilder): N }).setup(builder).mul(mix(vec3(...SHADED), vec3(1), world.night))
    const up = dir.y
    const air = this.around(sky.map)
    const level = float(getTextureLevel(this)).toVar()
    const flat = dir.xz.length().max(0.05)
    // 둘레의 집들: 방위를 고르지 않은 폭으로 나눠 집마다 높이와 벽색을 달리하고, 이웃과는 짧게 잇는다.
    // 잡음으로 윤곽을 그리면 굽은 도장이 그 톱니를 그대로 키워 찢긴 종이 같은 경계가 생긴다
    const turn = atan(dir.z, dir.x)
      .div(Math.PI * 2)
      .add(1)
      .mul(HOUSES)
    const spot = uint(floor(this.at.x.div(7)).add(8192))
    const house = (i: N): N => hash3(uvec3(uint(i).mod(uint(HOUSES)), spot, uint(23)))
    const next = smoothstep(0.82, 1, turn.fract())
    const block = mix(house(floor(turn)), house(floor(turn).add(1)), next).toVar()
    const edge = air.a.mul(block.x.mul(0.6).add(0.7))
    // 도장이 거칠수록 경계가 넓게 번진다
    const soft = level.mul(0.5).add(0.09)
    const seen = smoothstep(edge.sub(soft), edge.add(soft), up.div(flat)).toVar()
    const around = air.rgb
    const wall = vec3(0.62, 0.59, 0.55).mul(block.y.mul(0.55).add(0.6))
    // 멀리 보이는 낮은 둘레는 하늘의 아랫단으로 이어진다. 벽과 하늘이 칼로 자른 듯 갈리지 않게 벽에도 하늘빛을 조금 섞는다
    const street = mix(around.mul(0.16), around.mul(wall), smoothstep(-0.16, 0.05, up))
    const above = pmremTexture(sky.map, dir, level).toVar()
    // 도장과 차 유리는 하늘을 옅은 회색으로 비춘다. 보이는 하늘의 채도를 그대로 비추면 그늘의 흰 차가 하늘색이 된다. 접합 유리와 틴트가 푸른 기를 덜고, 안쪽의 어두운 회색과 섞인다
    const pale = mix(above, vec3(lum(above)).mul(1.08), this.glass.mul(0.3).add(0.35))
    return mix(street, pale, seen)
  }
}
