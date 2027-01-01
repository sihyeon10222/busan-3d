import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshPhysicalNodeMaterial,
  NoColorSpace,
  PhysicalLightingModel,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector3,
} from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { positionPrevious, positionViewDirection } from 'three/tsl'
import { loadPixels, type Pixels } from '../../../shared/lib/loader'
import { stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalView,
  normalWorld,
  normalize,
  positionGeometry,
  positionWorld,
  pow,
  saturate,
  sin,
  smoothstep,
  sqrt,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { cityUv, maps, world } from '../../../shared/tsl/world'
import { applyCityLight } from './facade-material'
import { fieldNoise, speciesNodes } from './forest-species'
import { SPAN } from './tile-geometry'

/** 나무 꼭대기 무늬(scripts/web/make_trees.py crown)의 한 변(m)과 높이 채널의 최댓값(m) */
const CROWN = { size: 160, height: 14 }
/** 나무가 한 그루씩 서는 거리 안에서 덮개가 내려앉는 구간(m). vegetation의 FAR.fill보다 조금 안쪽이어야 틈이 생기지 않는다 */
const SINK = { from: 300, to: 520 }
/** 내려앉은 덮개는 나무 밑 덤불이 된다. 가까이에서는 땅속 깊이 숨는다(지면 높이가 8m 격자라 벼랑에서는 얕게 묻으면 벽처럼 드러난다) */
const SCRUB = { height: 1.3, depth: 45, from: 70, to: 170 }

const picture = (bytes: Uint8Array<ArrayBuffer>, width: number, height: number, repeat: boolean) => {
  const t = new DataTexture(bytes, width, height, RGBAFormat, UnsignedByteType)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = repeat ? 8 : 1
  t.needsUpdate = true
  return dropPixels(t)
}

/** 채널을 세로로 쌓은 회색 그림을 RGBA로 되돌린다. */
const unstack = (p: Pixels) => {
  const n = (p.width * p.height) / 4
  const out = new Uint8Array(n * 4)
  for (let c = 0; c < 4; c++) for (let i = 0, s = c * n * 4; i < n; i++) out[i * 4 + c] = p.pixels[s + i * 4]
  return out
}

/** 잎 무더기의 햇빛: 넓게 감싸는 확산과, 해를 마주 볼 때 밝은 투과. open은 이웃 나무에 가리지 않는 정도, leaf는 숲인 몫(나머지는 보통 확산). */
class CanopyLighting extends PhysicalLightingModel {
  constructor(
    private albedo: N,
    private open: N,
    private leaf: N,
  ) {
    super()
  }

  override direct({ lightDirection, lightColor, reflectedLight }: { lightDirection: N; lightColor: N; reflectedLight: { directDiffuse: N } }) {
    const nl = dot(normalView, lightDirection).toVar()
    const toward = pow(saturate(dot(positionViewDirection, lightDirection.negate())), 5)
    const back = saturate(nl.negate().add(0.45).div(1.45)).mul(toward.mul(0.6).add(0.12)).mul(0.32)
    const c = this.albedo.mul(saturate(nl.add(0.28).div(1.28)).mul(0.68)).add(this.albedo.mul(vec3(1.25, 1.3, 0.7)).mul(back))
    reflectedLight.directDiffuse.addAssign(
      vec3(lightColor)
        .mul(mix(this.albedo.mul(saturate(nl)), c.mul(this.open), this.leaf))
        .div(Math.PI),
    )
  }
}

class CanopyMaterial extends MeshPhysicalNodeMaterial {
  albedo: N = vec3(0.03)
  open: N = float(1)
  leaf: N = float(1)

  override setupLightingModel() {
    return new CanopyLighting(this.albedo, this.open, this.leaf) as never
  }
}

/** 덮개의 밝기 배율. 가까운 숲 나무(vegetation의 forestLook)와 같은 자리에서 이어지게 맞춘 값이라 함께 바꾼다 */
const GAIN = 1.15
/** 700m 안의 덮개가 먼 덮개에 견주어 받는 햇빛과 색의 몫. 1차는 0.5, 0.75였다(나무 사이의 틈이 검던 때의 값) */
const NEAR = { open: 0.7, color: 0.88 }
/** 해를 등진 비탈에 남는 햇빛의 몫 */
const LEE = 0.3
/** 덮개 높이를 흔드는 덩어리의 크기(m)와 높이(m) */
const WAVE = { wide: 23, fine: 8.5, height: 2.4 }
/** 수종 갈래의 색(휘도에 곱하는 값) */
const HUE = { pine: vec3(0.52, 1.02, 0.54), broadleaf: vec3(0.82, 1.09, 0.3), bamboo: vec3(0.95, 1.3, 0.34) }

/**
 * 2차에서 더한 효과의 스위치(재질의 userData에도 걸린다). 0이면 그 효과가 꺼진다.
 * species = 수종 갈래의 색, relief = 능선의 그늘진 쪽과 골의 어둠, wave = 덮개 높이의 덩어리, pale = 채도를 더는 몫
 */
const look = { species: uniform(1), relief: uniform(1), wave: uniform(1), pale: uniform(0.42) }

/** 식생 기능이 덮개를 다루는 손잡이 */
export interface CanopyHandle {
  /** 1이면 나무가 한 그루씩 서는 거리에서 덮개가 내려앉는다 */
  sink: { value: number }
  /** 눈의 자리. 그림자를 그릴 때 cameraPosition은 해의 자리라서 따로 받는다 */
  eye: { value: Vector3 }
  /** 내려앉는 거리의 배율. 나무를 심는 거리(품질)와 같아야 틈이 생기지 않는다 */
  reach: { value: number }
  /** 1이면 내려앉은 덮개를 덤불로도 남기지 않고 땅속에 숨긴다. 산비탈을 걷는 눈높이에서는 덤불이 능선 위에 매끈한 검은 덩어리로 걸린다 */
  bare: { value: number }
  /** 덮개 형상이 없는 먼 타일의 지면 재질에 숲을 칠한 재질. 가까운 덮개와 색과 빛이 이어진다 */
  paintFar(ground: MeshPhysicalNodeMaterial): MeshPhysicalNodeMaterial
}

const noise = (ch: 'x' | 'y', p: N, scale: number) => maps.noise.sample(p.mul(scale / 4))[ch]

/**
 * 숲 덮개. 숲을 바로 위에서 본 그림(법선, 높이, 밝기)을 입히고, 높이로 나무끼리 드리우는 그늘을 만든다.
 * 같은 무늬가 되풀이되어 보이지 않게 넓은 잡음이 고른 두 자리를 섞는다.
 */
export const createCanopyMaterial = () => {
  const m = new CanopyMaterial()
  m.name = 'canopy'
  const sink = uniform(0)
  const eye = uniform(new Vector3())
  const reach = uniform(1)
  const bare = uniform(0)
  const gain = uniform(GAIN)
  const farOpen = uniform(0.88)
  const sunny = uniform(1.6)
  m.userData = { gain, farOpen, sunny, ...look }
  const w = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz
  const away = eye.sub(w).length()
  const low = smoothstep(reach.mul(SINK.from), reach.mul(SINK.to), away).oneMinus().mul(sink)
  const ground = (dx: number, dz: number): N => maps.terrain.sample(cityUv(w.add(vec3(dx, 0, dz)))).level(0).r
  const scrub = ground(0, 0).add(mix(float(-SCRUB.depth), float(SCRUB.height), smoothstep(SCRUB.from, SCRUB.to, away).mul(bare.oneMinus())))
  // 덮개의 윗면을 덩어리지게 흔든다. 가장자리에서 땅으로 내려오는 면은 그대로 둔다
  const top = smoothstep(0.35, 0.8, attribute('normal', 'vec4').y)
  const swell = fieldNoise(w.xz.div(WAVE.wide)).toVar()
  const lifted = w.y.add(
    swell
      .sub(0.5)
      .mul(2 * WAVE.height)
      .add(
        fieldNoise(w.xz.div(WAVE.fine).add(3.3))
          .sub(0.5)
          .mul(WAVE.height * 0.8),
      )
      .mul(top)
      .mul(look.wave),
  )
  m.positionNode = Fn(() => {
    const at = positionGeometry.add(vec3(0, mix(lifted, min(w.y, scrub), low).sub(w.y).div(SPAN), 0)).toVar()
    // 시간 누적이 쓰는 앞 프레임 자리. 비워 두면 내려앉기 전 자리로 읽혀 덤불이 번진다
    positionPrevious.assign(at)
    return at
  })()
  // 덮개의 4m 네모 면이 드러나지 않게 비탈의 방향은 지면 높이에서 새로 구한다
  const E = 14
  const slope = normalize(varying(vec4(ground(-E, 0).sub(ground(E, 0)), 2 * E, ground(0, -E).sub(ground(0, E)), low)).xyz).toVar()
  const under = varying(low)
  // 골(둘레보다 낮은 자리)과 마루. 둘레 네 곳의 평균 높이에서 제 높이를 뺀 값(m)
  const R = 45
  const hollow = varying(vec2(ground(-R, 0).add(ground(R, 0)).add(ground(0, -R)).add(ground(0, R)).mul(0.25).sub(ground(0, 0)), swell))
  const valley = smoothstep(1, 8, hollow.x).mul(look.relief)
  const crest = smoothstep(1, 8, hollow.x.negate()).mul(look.relief)
  // 원본은 1km 안에서는 덮개 없이 나무만 서 있어 틈이 어둡고, 그 밖에서는 덮개가 해를 고르게 받아 밝다. 그 차이를 거리로 잇는다
  const wideView = smoothstep(700, 2300, positionWorld.sub(cameraPosition).length())

  // 받기 전에는 고른 색 한 점을 쓰고, 받으면 갈아 끼운다
  const crown = texture(picture(new Uint8Array([128, 128, 126, 98]), 1, 1, true))
  void loadPixels('vegetation/crown.webp').then((s) => (crown.value = picture(unstack(s), s.width, s.height / 4, true)))
  const p = positionWorld.xz
  const q = p.div(CROWN.size)
  const gx = dFdx(q)
  const gy = dFdy(q)
  const pick = noise('x', p, 0.011).mul(9).toVar()
  const place = (i: N): N => q.add(fract(sin(vec2(i.mul(12.9898), i.mul(78.233))).mul(43758.5453)))
  const ia = floor(pick)
  const at = (uv: N): N => crown.sample(uv).grad(gx, gy)
  const A = at(place(ia)).toVar()
  const B = at(place(ia.add(1))).toVar()
  // 높은 나무가 이긴다: 두 무늬가 겹쳐 비치지 않고 나무 단위로 갈린다
  const k = smoothstep(0.35, 0.65, fract(pick).add(B.b.sub(A.b).mul(0.5))).toVar()
  const t = mix(A, B, k).toVar()

  // 해 쪽 이웃 나무의 높이로 만드는 그늘. 비탈이 해를 향하면 덜 가린다
  const flat = vec2(world.sunDir.x, world.sunDir.z)
  const tilt = length(flat).max(1e-3)
  const dir = flat.div(tilt)
  const climb = world.sunDir.y.div(tilt).add(dot(slope.xz, dir).div(slope.y.max(0.2)))
  const main = place(ia.add(smoothstep(0.49, 0.51, k)))
  let over: N = float(-5)
  for (const s of [2.2, 5, 9])
    over = max(
      over,
      at(main.add(dir.mul(s / CROWN.size)))
        .b.sub(t.b)
        .mul(CROWN.height)
        .sub(climb.mul(s)),
    )
  // 나무가 화소보다 작아지면 높이가 뭉개져 그늘이 사라지므로 평균값으로 넘어간다
  const pixel = min(length(gx), length(gy)).mul(CROWN.size)
  // 능선의 그늘진 쪽: 비탈이 해를 등질수록 햇빛을 덜 받는다. 평지는 그대로다(둥근 수관의 감싸는 확산만으로는 산이 한 덩어리로 납작해 보인다)
  const facing = dot(slope, vec3(world.sunDir))
  const lee = mix(
    float(1),
    smoothstep(-0.2, world.sunDir.y.mul(0.9).max(0.05), facing)
      .mul(1 - LEE)
      .add(LEE),
    look.relief,
  )
  // 수십 미터의 덩어리: 해 쪽 이웃이 더 높으면 그늘이다. 화소가 덩어리만큼 커지면 평균으로 넘어간다
  const coarse = smoothstep(WAVE.wide * 0.3, WAVE.wide * 0.9, pixel)
  const ahead = fieldNoise(p.add(dir.mul(7)).div(WAVE.wide))
  const clump = mix(smoothstep(0.02, 0.22, ahead.sub(hollow.y)).mul(0.4).oneMinus(), float(0.86), coarse)
  const massed = mix(float(1), clump, look.wave)
  m.open = mix(smoothstep(-0.4, 1.8, over).mul(0.7).oneMinus(), farOpen, smoothstep(0.9, 3.5, pixel))
    .mul(sunny)
    .mul(wideView.mul(1 - NEAR.open).add(NEAR.open))
    .mul(lee)
    .mul(massed)
    .mul(valley.mul(0.25).oneMinus())

  const nx = t.r.mul(2).sub(1)
  const nz = t.g.mul(2).sub(1)
  const ny = sqrt(float(1).sub(nx.mul(nx)).sub(nz.mul(nz)).max(0.1))
  const n = normalize(vec3(slope.x.add(nx.mul(0.95)), slope.y.mul(ny), slope.z.add(nz.mul(0.95))))
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(n, 0)).xyz)

  // 위성에서 뽑은 넓은 범위의 색 변화(1 = 그대로). 숲에서는 평균 0.5쯤이라 이것이 빠지면 산이 밝은 연두가 된다
  // 화소 단계의 그림은 16장까지라 숲 범위를 같은 크기의 색 그림 넷째 채널에 싣는다
  const tint = texture(picture(new Uint8Array([58, 72, 38, 0]), 1, 1, false))
  const loaded = uniform(0)
  const ragged = uniform(0.55)
  m.userData.ragged = ragged
  void Promise.all([loadPixels('global/tint.webp'), loadPixels('vegetation/cover.webp').catch(() => null)]).then(([a, b]) => {
    loaded.value = b ? 1 : 0
    const out = new Uint8Array(a.pixels.buffer as ArrayBuffer)
    for (let i = 3; i < out.length; i += 4) out[i] = b ? b.pixels[i - 3] : 0
    tint.value = picture(out, a.width, a.height, false)
  })
  // 덮개는 4m 네모 칸으로 끝나 숲 가장자리가 계단이 된다. 10m로 평균한 숲 범위를 이어 읽어 둥근 경계를 만들고,
  // 나무 높이 무늬로 흔들어 나무 한 그루 크기로 들쭉날쭉하게 자른다. 자료를 받기 전(범위 0)에는 자르지 않는다
  const extent = tint.sample(cityUv()).a
  // 80m로 흐린 숲 범위가 덜 찼으면 가장자리다. 대숲은 거기에만 선다
  const edge = smoothstep(0.7, 0.93, tint.sample(cityUv()).level(3).a).oneMinus()
  const kind = speciesNodes(p, edge)
  m.maskNode = extent.add(t.b.sub(0.45).mul(0.75)).greaterThan(ragged).or(loaded.lessThan(0.5))

  /**
   * light = 나무의 휘도. 어두운 나무는 곰솔(푸른 기), 밝은 나무는 참나무류(누런 기).
   * 수종 갈래(솔숲, 활엽수림, 대숲)가 자리마다 그 섞임을 한쪽으로 기울인다. 사진의 산은 짙은 솔숲과 누런 활엽수림, 밝은 대숲이 얼룩진다
   */
  const foliage = (light: N): N => {
    const byTree = smoothstep(0.012, 0.055, light)
    const lean = mix(byTree, byTree.mul(0.3).add(kind.pine.oneMinus().mul(0.7)), look.species)
    const old = mix(vec3(0.66, 1.165, 0.37), vec3(0.73, 1.155, 0.225), byTree)
    const bamboo = kind.bamboo.mul(look.species)
    const hue = mix(mix(old, mix(HUE.pine, HUE.broadleaf, lean), look.species), HUE.bamboo, bamboo)
    // 대숲은 낱낱의 수관이 없이 고르게 밝다
    const tone = mix(light, float(0.034), bamboo.mul(0.6))
      .mul(mix(float(1), mix(float(0.86), float(1.04), lean), look.species))
      .mul(bamboo.mul(0.8).add(1))
    const zone = mix(vec3(1.08, 1, 0.8), vec3(0.8, 0.95, 0.96), stepBl(noise('y', p, 0.02), 0.35, 0.65)).mul(noise('x', p, 0.012).mul(0.7).add(0.65))
    const c = hue
      .mul(tone)
      .mul(zone)
      .mul(mix(vec3(1), tint.sample(cityUv()).rgb.mul(2), 0.6))
      .mul(gain)
    // 먼 숲일수록 채도가 빠진다. 공기의 푸른 빛만 얹으면 초록 위의 파랑이라 청록이 된다(사진의 8km 밖 산은 푸른 회색)
    const fade = look.pale.add(smoothstep(1500, 7000, positionWorld.sub(cameraPosition).length()).mul(look.pale).mul(0.8))
    return mix(c, vec3(0.92, 1, 0.84).mul(c.dot(vec3(0.2126, 0.7152, 0.0722))), fade)
  }
  // 숲 가장자리에서 땅으로 내려오는 가파른 면은 나무 밑의 어둠이다. 그대로 두면 무늬가 세로로 늘어져 줄무늬가 된다
  const skirt = varying(smoothstep(0.35, 0.8, attribute('normal', 'vec4').y))
    .mul(0.75)
    .add(0.25)
  // 골은 어둡고 축축하고, 마루는 볕에 마른다
  const lie = valley.mul(0.3).oneMinus().mul(crest.mul(0.12).add(1))
  const c = foliage(t.a.mul(t.a).div(4))
    .mul(under.mul(0.45).oneMinus())
    .mul(wideView.mul(1 - NEAR.color).add(NEAR.color))
    .mul(skirt)
    .mul(lie)
    .toVar()
  m.albedo = c
  m.colorNode = c
  m.roughnessNode = float(0.9)
  // 비스듬히 볼 때 하늘이 비쳐 산이 허옇게 뜨지 않게 한다. 원본도 잎에는 광택이 없다
  m.specularIntensityNode = float(0.05)
  applyCityLight(m, c)

  const paintFar = (ground: MeshPhysicalNodeMaterial) => {
    const f = new CanopyMaterial()
    f.name = 'ground-far-forest'
    const wood = smoothstep(0.12, 0.42, tint.sample(cityUv()).a).toVar()
    // 5km 밖에서는 나무가 화소보다 작다. 무늬 그림 대신 그 평균 휘도에 잡음만 얹는다
    const mixed = mix(vec3(ground.colorNode as N), foliage(noise('y', p, 0.05).mul(0.03).add(0.021)), wood).toVar()
    f.albedo = mixed
    f.colorNode = mixed
    f.leaf = wood
    // 먼 산도 능선의 그늘진 쪽이 어두워야 가까운 덮개와 이어진다. 지면 형상의 법선을 그대로 쓴다
    const farFacing = dot(normalWorld, vec3(world.sunDir))
    f.open = farOpen.mul(sunny).mul(
      mix(
        float(1),
        smoothstep(-0.2, world.sunDir.y.mul(0.9).max(0.05), farFacing)
          .mul(1 - LEE)
          .add(LEE),
        look.relief,
      ),
    )
    f.roughnessNode = ground.roughnessNode
    f.specularIntensityNode = mix(float(0.6), float(0.05), wood)
    applyCityLight(f, mixed)
    return f
  }
  createCanopyMaterial.handle = { sink, eye, reach, bare, paintFar }
  return m
}
/** 마지막에 만든 덮개의 손잡이. 도시를 다 불러온 뒤에 기능이 켜지므로 그때는 늘 있다 */
createCanopyMaterial.handle = null as CanopyHandle | null
