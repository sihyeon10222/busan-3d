import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataArrayTexture,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  RGBAFormat,
  UnsignedByteType,
  type Texture,
} from 'three/webgpu'
import type { Pixels } from '../../../shared/lib/loader'
import { stepBl } from '../../../shared/tsl/math'
import { movedPosition } from '../../../shared/tsl/motion'
import { packedUint } from '../../../shared/tsl/packed'
import {
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  log2,
  max,
  mix,
  modelWorldMatrix,
  normalLocal,
  positionLocal,
  positionWorld,
  saturate,
  screenCoordinate,
  select,
  smoothstep,
  step,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from '../../../shared/tsl/tsl'
import type { NearCells } from './near-cells'
import { perMeter, vec4 } from './nodes'
import { noise } from './surfaces'
import { decodeNits, type ZoneLight } from './zone-light'

/** scripts/web/zone_props.py의 KIND. */
const KIND = { paint: 0, skin: 1, cloth: 2, hair: 3, wood: 4, stone: 5, glass: 6, lamp: 7, body: 8 }

const surface = (m: MeshPhysicalNodeMaterial, mask: NearCells | null) => {
  const flat = (k: string) => varying(attribute(k, 'vec4')).setInterpolation('flat')
  const col = flat('col')
  const kind = varying(attribute('surface', 'vec4').w.mul(127).round()).setInterpolation('flat')
  if (mask) {
    const cell = packedUint('cell', 8)
    m.positionNode = movedPosition(mix(positionLocal, vec3(0, -500, 0), step(0.5, mask.shown(cell.x, cell.y))))
    // 화면에서는 접어 없앤 칸도 그림자는 이 거친 단계가 드리운다
    ;(m as unknown as { castShadowPositionNode: unknown }).castShadowPositionNode = positionLocal
  }
  return { par: flat('par'), color: col.rgb.mul(col.rgb), random: col.a, is: (k: number) => select(kind.sub(k).abs().lessThan(0.5), float(1), float(0)) }
}

/** 가로등, 볼라드, 의자, 사람처럼 정점 색으로만 칠하는 것. */
export const createPropMaterial = (light: ZoneLight, mask: NearCells | null) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-prop-frame'
  const s = surface(m, mask)
  const own = positionLocal
  const w = vec2(own.x.add(own.z), own.y)
  const n1 = noise('y', w.add(s.random.mul(7)), 2.4).toVar()
  const grit = noise('w', vec2(own.x.add(own.y.mul(0.3)), own.z.add(own.y)), 60)
  const cloth = s.is(KIND.cloth)
  const wood = s.is(KIND.wood)
  const stone = s.is(KIND.stone)
  let c = s.color.mul(n1.mul(0.24).add(0.88))
  c = mix(
    c,
    s.color.mul(
      noise('z', vec2(own.x.add(own.z).mul(16), own.y.mul(3)), 1)
        .mul(0.8)
        .add(0.6),
    ),
    wood,
  )
  c = mix(c, s.color.mul(grit.mul(0.9).add(0.55)).mul(n1.mul(0.4).add(0.8)), stone)
  // 옷은 주름진 곳이 어둡다
  const fold = noise('z', vec2(own.x.mul(2.2).add(own.z.mul(1.4)), own.y.mul(0.9)).add(s.random.mul(11)), 4)
  c = mix(c, s.color.mul(fold.mul(0.7).add(0.65)), cloth).toVar('zPropColor')
  const lamp = s.is(KIND.lamp)
  m.colorNode = c
  m.roughnessNode = s.par.x
  m.metalnessNode = s.par.y
  light.apply(m, c, { emissive: s.color.mul(decodeNits(s.par.z)).mul(lamp) })
  return m
}

/** 차의 창, 검은 몰딩, 등 그림: r 유리, g 검정, b 전조등·크롬, a 후미등. */
const carMasks = (masks: Uint8Array, count: number, size: number) => {
  const t = new DataArrayTexture(masks as Uint8Array<ArrayBuffer>, size, size, count)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** 세운 차. */
export const createCarMaterial = (t: DataArrayTexture, count: number, light: ZoneLight, mask: NearCells | null) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-car-frame'
  const s = surface(m, mask)
  const own = positionLocal
  const layer = s.par.w.mul(255).round()
  const q = texture(t, vec2(uv().x, uv().y.oneMinus()))
    .depth(layer.min(count - 1))
    .mul(s.is(KIND.body))
  const cut = (x: ReturnType<typeof float>) => smoothstep(0.36, 0.64, x)
  const glass = cut(q.r).max(s.is(KIND.glass)).toVar()
  const black = cut(q.g).toVar()
  const head = cut(q.b).toVar()
  const tail = cut(q.a).toVar()
  const n1 = noise('y', vec2(own.x.add(own.z), own.y).add(s.random.mul(9)), 1.8)
  const dust = stepBl(n1, 0.35, 0.8).mul(0.1).add(0.015)
  const body = mix(s.color, vec3(0.165, 0.15, 0.128), dust)
  let c = mix(body, vec3(0.012, 0.012, 0.013), black)
  c = mix(c, vec3(0.016, 0.019, 0.02), glass)
  c = mix(c, vec3(0.42, 0.44, 0.46), head)
  c = mix(c, vec3(0.24, 0.008, 0.007), tail).toVar('zCarColor')
  const paint = s.is(KIND.body).mul(black.oneMinus()).mul(glass.oneMinus())
  m.colorNode = c
  m.roughnessNode = mix(mix(s.par.x, float(0.24).add(dust.mul(0.5)), paint), float(0.04), glass)
  m.metalnessNode = mix(s.par.y, float(0.25), paint).mul(glass.oneMinus())
  m.specularColorNode = vec3(mix(float(1), float(1.5), paint))
  light.apply(m, c, {
    emissive: vec3(1, 0.05, 0.03)
      .mul(tail)
      .mul(decodeNits(float(0.37)))
      .add(s.color.mul(decodeNits(s.par.z)).mul(s.is(KIND.lamp))),
    gloss: true,
  })
  return m
}

createCarMaterial.masks = carMasks

export const leafTexture = (p: Pixels): Texture => {
  // 위 절반이 색, 아래 절반이 덮임. 한 장으로 합친다
  const h = p.height / 2
  const n = p.width * h
  // 한 프레임 안에 끝나게 화소를 네 바이트씩 옮긴다
  const from = new Uint32Array(p.pixels.buffer, p.pixels.byteOffset, n * 2)
  const out = new Uint32Array(n)
  for (let i = 0; i < n; i++) out[i] = (from[i] & 0xffffff) | ((from[i + n] & 255) << 24)
  const t = new DataTexture(new Uint8Array(out.buffer), p.width, h, RGBAFormat, UnsignedByteType)
  t.wrapS = t.wrapT = ClampToEdgeWrapping
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

/** 잎 덩어리, 풀, 짚. 멀어져 작은 밉을 쓸수록 덮임이 묽어지므로 그만큼 키워 나무가 성기어지지 않게 한다. */
export const createLeafMaterial = (map: Texture, width: number, light: ZoneLight, mask: NearCells | null) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'zone-leaf-frame'
  const s = surface(m, mask)
  const q = uv()
  // 잎을 덮임 그대로 뜬 그림(zone_props.py의 leaf_tiles)이면 1. 옛 그림은 0이라 예전 셈이 그대로 남는다
  const fine = s.par.y.toVar('zLeafFine')
  const t = texture(map, q).bias(mix(float(light.look.leaf ?? 0), float(-1.6), fine))
  const level = max(log2(max(dFdx(q).length(), dFdy(q).length()).mul(width)), 0)
  const c = s.color.mul(t.rgb.mul(t.rgb).mul(2.5)).mul(s.random.mul(0.3).add(0.85)).toVar('zLeafColor')
  m.colorNode = c
  // 가까운 솔잎은 덮임 그대로 두어야 성긴 끝이 살고, 멀어지면 덩어리째 비쳐 보이므로 그때부터 키운다
  m.opacityNode = t.a.mul(mix(level.mul(0.1), level.sub(3.4).max(0).mul(0.3), fine).add(1))
  // 문턱을 화소와 프레임마다 흩뜨려 TRAA가 평균내게 한다. 한 값으로 자르면 화소보다 가는 솔잎이 모두 사라지고
  // 덩어리의 윤곽만 남아 소나무가 활엽수처럼 보인다. 가까운 잎은 그대로 또렷하게 자른다
  // alphaTest를 켜면 그림자 패스가 색 노드의 알파(늘 1)를 보고 잎판을 네모꼴로 드리운다. 그림자는 따로 자른다
  m.maskShadowNode = t.a.greaterThan(mix(float(0.5), float(0.3), fine))
  const tick = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (frameId % 32) * 5.588)
  const p = screenCoordinate.xy.add(tick)
  const ign = p.x.mul(0.06711056).add(p.y.mul(0.00583715)).fract().mul(52.9829189).fract()
  // 문턱을 0.12에서 시작하면 바늘의 가는 끝이 잘리고 속은 꽉 차서, 솔잎 무리가 활엽수 잎처럼 뭉툭해진다
  m.alphaTestNode = mix(float(0.5), mix(ign.mul(0.8).add(0.12), ign.mul(0.96).add(0.02), fine), smoothstep(0, 1.2, level))
  m.roughnessNode = s.par.x
  // 뒤에서 본 잎의 법선을 뒤집지 않는다. 뒤집으면 아래를 보게 되어 그 판만 검게 탄다
  m.normalNode = transformNormalToView(attribute('normal', 'vec3'))
  // 법선을 나무 바깥쪽으로 눕혀 두어 시선과 등진 잎이 많다. 반사를 두면 모두 스치는 각으로 보고 허옇게 뜬다
  m.specularIntensityNode = float(0)
  light.apply(m, c, { normal: varying(attribute('normal', 'vec3')).normalize() })
  return m
}

/** 전선. 한 화소보다 가늘어지면 화면에서 끊기므로 거리에 비례해 굵기를 지킨다. */
export const createWireMaterial = (light: ZoneLight) => {
  // 관의 옆면 넷 가운데 둘만 내보낸다(zone_props.py의 half_tubes)
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'zone-wire-frame'
  const world = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz
  const grow = world.sub(cameraPosition).length().mul(0.00035).sub(0.008).max(0).min(0.05)
  m.positionNode = movedPosition(positionLocal.add(normalLocal.mul(grow.mul(perMeter()))))
  m.colorNode = vec3(0.022, 0.022, 0.024)
  m.roughnessNode = float(0.55)
  light.apply(m, vec3(0.022, 0.022, 0.024))
  return m
}

/** 차와 사람 밑의 짙은 그늘. 하늘빛 부피에는 움직일 수 있는 것이 없어, 이것이 없으면 떠 보인다. */
export const createBlobs = (all: Float32Array, lanes: boolean) => {
  // 행: 동, 북, 높이, 방향, 반길이, 반너비, 차로 위인지
  const rows = Float32Array.from(
    Array.from({ length: all.length / 7 }, (_, i) => all.subarray(i * 7, i * 7 + 7))
      .filter((r) => lanes || !r[6])
      .flatMap((r) => [...r.subarray(0, 6)]),
  )
  const n = rows.length / 6
  const pos = new Float32Array(n * 12)
  const st = new Float32Array(n * 8)
  const idx = new Uint32Array(n * 6)
  const o = [rows[0], 0, -rows[1]]
  for (let i = 0; i < n; i++) {
    const [x, y, z, a, l, w] = rows.subarray(i * 6, i * 6 + 6)
    ;[
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].forEach(([u, v], k) => {
      const e = u * l * 1.12
      const f = v * w * 1.12
      pos.set([x + e * Math.cos(a) - f * Math.sin(a) - o[0], z + 0.03, -(y + e * Math.sin(a) + f * Math.cos(a)) - o[2]], (i * 4 + k) * 3)
      st.set([u, v], (i * 4 + k) * 2)
    })
    idx.set(
      [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k),
      i * 6,
    )
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('uv', new BufferAttribute(st, 2))
  g.setIndex(new BufferAttribute(idx, 1))
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  m.name = 'zone-blob'
  const e = uv().abs()
  m.colorNode = vec3(0)
  m.opacityNode = saturate(
    smoothstep(1, 0.45, e.x)
      .mul(smoothstep(1, 0.3, e.y))
      .mul(0.72),
  ).mul(smoothstep(60, 160, positionWorld.sub(cameraPosition).length()).oneMinus())
  const mesh = new Mesh(g, m)
  mesh.position.set(o[0], o[1], o[2])
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  return mesh
}
