import { DoubleSide, MeshPhysicalNodeMaterial, type Texture } from 'three/webgpu'
import { instanceTransform } from '../../../shared/scene/instance-field'
import {
  Fn,
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  log2,
  max,
  mix,
  positionGeometry,
  positionWorld,
  smoothstep,
  texture,
  uv,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { blend, dither } from './cliff-blend'
import { fbm } from './fbm'
import type { ZoneLight } from './zone-light'

/** 인스턴스 색의 상한(zone_tj_grove.py가 이 값으로 나눠 담는다) */
const TOP = 1.25

const own = () => {
  const raw = varying(attribute('col', 'vec4')).setInterpolation('flat')
  return raw.rgb.mul(raw.rgb)
}

/**
 * 숲의 잎판. 가까운 부품의 잎(prop-materials.ts)과 같은 그림 방식이고 나무마다 인스턴스로 놓는다.
 * shadowOnly면 화면에는 그리지 않고 그림자만 드리운다. 눈앞의 나무도 그림자는 거친 단계가 맡아 삼각형을 아낀다.
 */
export const createGroveLeafMaterial = (map: Texture, width: number, light: ZoneLight, shadowOnly = false) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = shadowOnly ? 'zone-grove-shadow-frame' : 'zone-grove-leaf-frame'
  const T = instanceTransform()
  const q = uv()
  // 솔잎이 화소보다 가늘어도 또렷한 그림을 읽어 흩뜨린다. 흐린 밉을 읽으면 끝이 뭉쳐 단풍잎처럼 보인다
  const t = texture(map, q).bias(-1.4)
  m.maskShadowNode = t.a.greaterThan(0.45)
  if (shadowOnly) {
    m.positionNode = vec3(0)
    ;(m as unknown as { castShadowPositionNode: N }).castShadowPositionNode = T.position
    light.own(m)
    return m
  }
  m.positionNode = T.position
  const level = max(log2(max(dFdx(q).length(), dFdy(q).length()).mul(width)), 0)
  // 하늘에서 내려다볼 때 바로 옆에 선 도시의 숲보다 어둡고 성겨 길을 따라 검은 띠가 진다. 걷는 자리에서 본 나무는 원본에 맞춘 색 그대로 둔다
  const far = smoothstep(20, 100, positionWorld.sub(cameraPosition).length()).mul(blend.air).toVar('zGroveFar')
  const c = own()
    .mul(T.color.mul(TOP))
    .mul(t.rgb.mul(t.rgb).mul(2.5))
    .mul(T.random.mul(0.3).add(0.85))
    .mul(
      mix(
        vec3(1),
        T.random
          .mul(1.4)
          .add(1.3)
          // 도시의 숲(vegetation의 forestLook)을 짙게 한 만큼 함께 내린 값이다
          .mul(vec3(0.66, 0.7, 0.44)),
        far,
      ),
    )
    .toVar('zGroveColor')
  m.colorNode = c
  m.opacityNode = t.a.mul(level.mul(0.06).add(1)).mul(far.mul(0.7).add(1))
  m.alphaTestNode = mix(float(0.5), dither().mul(0.8).add(0.12), smoothstep(0, 1.2, level))
  // 잎판은 해를 정면으로 받아 한낮에 형광 연두로 뜬다. 도시의 나무처럼 서로 가리는 몫을 덜어 낸다
  ;(m as unknown as { receivedShadowNode: N }).receivedShadowNode = Fn(([shadow]: N[]) => shadow.mul(mix(float(1), float(0.22), far)))
  m.roughnessNode = float(0.8)
  m.normalNode = T.normal
  m.specularIntensityNode = float(0)
  light.apply(m, c, { normal: varying(attribute('normal', 'vec3')).normalize() })
  return m
}

/** 줄기와 가지. 해송의 껍질은 거북 등처럼 갈라진 잿빛 갈색이다. */
export const createGroveWoodMaterial = (light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-grove-wood-frame'
  const T = instanceTransform()
  m.positionNode = T.position
  const p = varying(positionGeometry)
  // 줄기는 세로로, 가지는 가로로 놓여 있다. 한 축만 늘이면 가지에 얼룩말 무늬가 진다
  const around = p.x.mul(1.3).add(p.z)
  const plate = fbm('z', vec2(p.x.mul(3.1).add(p.z.mul(2.3)), p.y.mul(1.5).add(p.x.sub(p.z).mul(2.2))), 3)
  const c = own()
    .mul(smoothstep(0.4, 0.56, plate).mul(0.9).add(0.35))
    .mul(fbm('w', vec2(around, p.y), 26).add(0.5))
    .toVar('zGroveWood')
  m.colorNode = c
  m.roughnessNode = float(0.94)
  m.normalNode = T.normal
  m.specularColorNode = vec3(0.5)
  light.apply(m, c)
  return m
}
