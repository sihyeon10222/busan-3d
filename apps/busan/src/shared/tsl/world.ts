import { Color, DataArrayTexture, DataTexture, Matrix3, Texture, Vector2, Vector3 } from 'three/webgpu'
import { hash3 } from './math'
import {
  Fn,
  If,
  cameraPosition,
  cos,
  exp,
  float,
  floor,
  log2,
  mix,
  normalWorldGeometry,
  positionWorld,
  saturate,
  select,
  sin,
  smoothstep,
  texture,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  type N,
} from './tsl'

/** 도시 범위: 원점 둘레 18km. 전역 그림의 0행이 북쪽 끝이다. */
export const CITY_SIZE = 18000

/** 모든 재질이 함께 읽는 값. 시간·장소가 바뀔 때 look 기능이 갱신한다. */
export const world = {
  sunDir: uniform(new Vector3(0, 1, 0)),
  /** 해가 높으면(한낮, 오후) 1 */
  noon: uniform(1),
  /**
   * 구운 그늘 가운데 무엇을 읽을지. 0 = 늦은 오후(shade.r), 1 = 한낮(shade.g). 달빛은 해보다 약해 높은 해의 그늘을 함께 쓴다.
   * 오후의 그늘(shade.b)은 이 값으로 고를 수 없다. 새 코드는 farCeiling()을 쓴다
   */
  highSun: uniform(1),
  /** 구운 그늘 천장 셋(shade.r 늦은 오후, shade.g 한낮, shade.b 오후)에 곱해 더하는 무게 */
  ceiling: uniform(new Vector3(0, 0, 1)),
  /** 해가 떠 있으면 1 */
  sunUp: uniform(1),
  /** 그늘을 채우는 빛의 스위치(아래 shadeFill) */
  shadeFill: uniform(1),
  /** 하늘빛의 세기(17:30 = 1, 해질녘은 약 0.03). 물색처럼 하늘빛을 되비추는 발광에 곱한다 */
  daylight: uniform(1),
  /** 밤 조명의 세기(가로등, 창) */
  night: uniform(0),
  /** 낮게 깔린 흰 해무가 빛을 흩는 정도(1/m). 480~920m 아래에만 있다 */
  haze: uniform(1.63e-5),
  /** 맑은 공기가 빛을 흩는 정도(1/m). 파란 쪽이 크다. 먼 산이 초록에서 푸른 회색으로 물러나는 까닭이다. 0이면 끈다 */
  clearAir: uniform(new Color(0, 0, 0)),
  /** 보이는 하늘의 온 방향 평균 x 산란색. 하늘빛의 세기와 색을 어림하는 데 쓴다(바다, 유리에 비친 거리) */
  hazeSky: uniform(new Color(0.12, 0.13, 0.13)),
  /**
   * 확산용 환경(조명용 하늘 x 채움빛 색)의 온 방향 평균. 그늘진 면이 실제로 받는 하늘빛이다.
   * 보이는 하늘(hazeSky)은 조명용 하늘보다 어둡고 푸르러, 유리에 비친 맞은편 벽의 밝기는 이 값에서 어림한다
   */
  fillSky: uniform(new Color(0.2, 0.2, 0.2)),
  /** 해의 복사조도 x 산란색 / 4pi. 해의 세기와 색을 어림하는 데 쓴다 */
  hazeSun: uniform(new Color(0.17, 0.15, 0.09)),
  /**
   * 수평선 쪽 공기의 색(공기를 끝까지 지난 시선이 닿는 빛). 하늘은 수평선에서 이 색으로 넘어가므로,
   * 하늘 그림의 아랫단에서 구해야 하늘과 바다 사이에 띠가 지지 않는다.
   */
  air: {
    /** 해가 있는(또는 진) 쪽의 방위(수평 단위 벡터의 동, 남) */
    toward: uniform(new Vector2(-1, 0)),
    /** 해의 반대쪽, 옆으로 돌수록 더하는 몫, 해 쪽에 더하는 빛 */
    far: uniform(new Color(0, 0, 0)),
    side: uniform(new Color(0, 0, 0)),
    glow: uniform(new Color(0, 0, 0)),
    /** 그늘 속 공기에 남는 몫(해가 아니라 하늘이 밝힌 만큼) */
    shade: uniform(1),
  },
  /** 도시 불빛이 공기에 번지는 세기(night 기능이 불빛 지도를 받으면 켜진다) */
  skyglow: uniform(0),
  /** 실시간 그림자가 닿는 거리(m) */
  shadowFar: uniform(700),
  /**
   * 반사용 환경맵을 보이는 하늘로 바꾸는 배율(지평선, 6도, 25도 위에 곱하고 skyTint로 나눈다).
   * 2차부터는 환경맵이 처음부터 보이는 하늘이라 모두 1이다. 읽는 쪽의 식은 그대로 두어도 된다
   */
  skyLow: uniform(new Color(1, 1, 1)),
  skyMid: uniform(new Color(1, 1, 1)),
  skyHigh: uniform(new Color(1, 1, 1)),
  skyTint: uniform(new Color(1, 1, 1)),
  /**
   * 뭉게구름 층. 2차원 밀도장 한 판(18km, 이음매 없음)을 보이는 하늘, 구름 그림자, 환경맵이 함께 읽는다.
   * 밀도는 고르게 펴져 있어 문턱이 곧 덮는 비율이다(cover 0.25면 하늘의 1/4).
   */
  cloud: {
    /** 구름이 뜬 높이(m) */
    height: uniform(1500),
    /** 덮는 비율(0~1). 0이면 구름이 없다 */
    cover: uniform(0),
    /** 구름 그늘의 짙기(0~1). 0이면 그림자를 끈다 */
    shade: uniform(0),
    /** 바람에 흘러간 자리(판의 몫) */
    drift: uniform(new Vector2(0, 0)),
  },
  exposure: uniform(2 ** 1.6),
  whiteBalance: uniform(new Matrix3()),
  time: uniform(0),
  /** 밤 불빛의 2차 효과 스위치(아래 nightFx). 화면 도구에서 __busan.world.nightFx.signBand.value = 0처럼 끈다 */
  nightFx: {
    shopHue: uniform(1),
    signBand: uniform(1),
    farCore: uniform(1),
    townFill: uniform(1),
    streaks: uniform(1),
    sheen: uniform(1),
    glints: uniform(1),
    gloss: uniform(1),
    /** 모래와 풀밭에서 비친 줄을 지우는 정도(아래 paved) */
    matte: uniform(1),
  },
}

const blank = () => new Texture()

/**
 * 8m 칸의 그림 셋(지붕, 지평선, 되비침)은 크기가 같아 배열 한 장으로 올린다. 그림을 따로 두면 빛을 받는 모든 재질이 표본기를 한 장씩 더 쓴다.
 * 층: 0 = rooftop, 1 = horizon, 2 = bounce. 값은 load-city가 maps.rooftop.value로 한 번에 채운다(세 노드가 같은 그림을 본다).
 */
const lowMaps = texture(new DataArrayTexture(new Uint8Array(4 * 3), 1, 1, 3))

/** 전역 그림. look·city 기능이 자료를 받으면 value를 채운다. */
export const maps = {
  shade: texture(blank()),
  rooftop: lowMaps.depth(0),
  horizon: lowMaps.depth(1),
  /** 둘레의 볕 받는 땅과 벽이 되비추는 해의 몫 / 1.5. R 늦은 오후, G 한낮, B 오후(scripts/web/bake_light.py bounce). A = 구름의 밀도장 */
  bounce: lowMaps.depth(2),
  terrain: texture(blank()),
  lamps: texture(blank()),
  /** 불빛의 양을 1km 안팎으로 흐린 작은 그림. 밤 공기의 빛에 쓴다 */
  glow: texture(blank()),
  /** 모래, 풀, 흙처럼 불빛을 비추지 않는 땅의 몫(scripts/web/bake_matte.py). 비친 줄을 그리는 재질만 읽는다. 받기 전에는 0이다 */
  matte: texture(new DataTexture(new Uint8Array(4), 1, 1)),
  noise: texture(blank()),
  voro: texture(blank()),
  detailA: texture(blank()),
  detailB: texture(blank()),
}

export const cityUv = (p: N = positionWorld): N =>
  vec2(p.x, p.z)
    .add(CITY_SIZE / 2)
    .div(CITY_SIZE)

/** 불빛이 비치는 바닥인지(1 = 포장, 0 = 모래·풀·흙). 마른 모래는 불빛을 비추지 않는다 */
export const paved = (p: N): N =>
  smoothstep(0.35, 0.65, maps.matte.sample(cityUv(p)).level(0).r)
    .mul(world.nightFx.matte)
    .oneMinus()

/** 구름 밀도장이 담는 가장 낮은 값. 그 아래는 구름이 되지 않아 8비트를 위쪽에만 쓴다(scripts/web/bake_light.py cloud). 덮는 비율은 1 - 이 값까지다 */
export const CLOUD_FLOOR = 0.7
/** 밀도장의 자리(0~1로 되풀이되는 판의 몫)에서 밀도(CLOUD_FLOOR~1)를 읽는다 */
export const cloudField = (at: N): N =>
  maps.bounce
    .sample(at.fract())
    .level(0)
    .a.mul(1 - CLOUD_FLOOR)
    .add(CLOUD_FLOOR)
/** 구름 밀도를 읽는다. xz = 동, 남(m). 판이 되풀이되고 바람에 흐른다 */
export const cloudDensity = (xz: N): N => cloudField(xz.div(CITY_SIZE).add(0.5).add(world.cloud.drift))

/** 밀도가 구름인 정도(0~1). soft = 가장자리의 폭(문턱을 넘은 가장 큰 값에 대한 몫) */
export const cloudAmount = (density: N, soft = 0.4): N => smoothstep(0, soft, density.sub(world.cloud.cover.oneMinus()).div(world.cloud.cover.max(1e-3)))

/**
 * 구름 그늘: 그 자리에 드는 햇빛의 몫(0~1). 해의 색 노드(bakedSun)에 이미 곱해져 있다.
 * 바다처럼 해의 색 노드를 쓰지 않는 재질은 제 햇빛에 이것을 곱한다.
 */
export const cloudShade: N = Fn(([p]: N[]) => {
  const out = float(1).toVar()
  If(world.cloud.shade.greaterThan(0), () => {
    const s = vec3(world.sunDir)
    // 해 쪽으로 구름 높이까지 올라간 자리의 밀도
    const q = p.xz.add(s.xz.mul(world.cloud.height.sub(p.y).max(0).div(s.y.max(0.08))))
    // 부피로 그린 구름은 가장자리 수백 m가 비친다. 그늘도 그만큼 풀어야 시가지에 오려 붙인 얼룩이 되지 않는다
    out.assign(cloudAmount(cloudDensity(q), 0.85).mul(world.cloud.shade).oneMinus())
  })
  return out
})

/**
 * 구운 그늘과 하늘빛을 읽는 자리. 4m 칸에 구운 값이라 벽의 화소가 제 건물 안쪽 칸을 읽으면 고층 밑동에 톱니 그늘이 진다.
 * 벽에서 9m 나간 자리를 읽고, 땅과 지붕은 제자리를 읽는다.
 */
export const besideWall: N = positionWorld.add(normalWorldGeometry.mul(vec3(9, 0, 9)))

const lift = (x: N): N => x.mul(x).mul(300)

/** 지금 시간대의 그늘 천장(지면 위 높이 m). s = maps.shade를 읽은 값 */
export const farCeiling = (s: N): N => lift(s.rgb.dot(vec3(world.ceiling)))

/** 도시 범위 안이면 1. 밖에서는 그림의 가장자리 값이 늘어지므로 구운 그늘을 쓰지 않는다. */
const insideCity = (uv: N): N => {
  const e = uv.sub(0.5).abs()
  return smoothstep(0.492, 0.499, e.x.max(e.y)).oneMinus()
}

/** 굽어 둔 그늘 천장으로 본 "해가 드는 정도"(0~1). far = 건물까지, hill = 산만. */
export const bakedSun: N = Fn(([p]: N[]) => {
  const uv = cityUv(p)
  const ground = maps.terrain.sample(uv).r.toVar()
  const s = maps.shade.sample(uv)
  const roof = maps.rooftop.sample(uv)
  const dist = p.sub(cameraPosition).length()
  const w = mix(float(0.7), float(2.5), smoothstep(300, 4000, dist))
  // 천장 높이에서 이미 거의 다 밝아야 한다. 경계를 천장의 위아래로 고르게 두면 그늘이 없는 평지(천장 = 지면)가 볕을 반만 받아, 실시간 그림자가 끝나는 700m 밖의 땅이 어두워진다
  const lit = (top: N, k: N) => smoothstep(ground.add(top).sub(k), ground.add(top).add(k.mul(0.2)), p.y)
  const far = lit(farCeiling(s), w)
  // 산만으로 생기는 그늘은 늦은 오후의 것만 구웠다. 해가 높을 때는 가까운 산 그늘도 실시간 그림자에 든다
  const hill = mix(float(1), lit(lift(roof.g), float(3)), world.ceiling.x)
  const k = smoothstep(world.shadowFar.mul(0.78), world.shadowFar.mul(0.98), dist)
  return mix(float(1), mix(hill, far, k), insideCity(uv))
    .mul(world.sunUp)
    .mul(cloudShade(p))
})

/** 구운 하늘 가림을 더 누르던 지수. 가려진 하늘 대신 벽이 되비추는 빛(interreflect)을 세는 만큼 누르지 않는다 */
const SKY_SQUEEZE = 1.3
/** 그늘을 채우는 빛의 스위치(0~1). 0이면 골목의 가려진 하늘을 검은 것으로 치던 전의 값으로 돌아간다 */
export const shadeFill = world.shadeFill
/** 하늘을 가린 둘레(벽과 길)의 평균 반사율. 콘크리트, 벽돌, 칠한 벽의 어림이고 붉은 쪽이 조금 높다 */
const TOWN_ALBEDO = vec3(0.41, 0.39, 0.37)

/**
 * 둘레의 벽과 길에서 여러 번 되비친 빛이 늘려 주는 몫(rgb). open = 하늘이 트인 정도(0~1).
 * 하늘을 가린 벽은 검은 판이 아니라 같은 골목의 빛을 받아 되비춘다. 골목이 깊을수록 몫이 커지고 빛이 벽의 색으로 따뜻해진다.
 * 트인 곳(open = 1)에서는 1이라 하늘에서 본 지붕과 마당은 그대로다
 */
export const interreflect = (open: N): N => vec3(1).div(vec3(1).sub(TOWN_ALBEDO.mul(shadeFill).mul(open.oneMinus())))

/**
 * 하늘빛이 닿는 정도(0~1). x = 지평선 쪽(20도 아래), y = 그 위.
 * 지면 값에서 둘레 지붕 높이의 값으로 올라가고, 그보다 솟은 고층은 다 열린 하늘로 간다.
 */
export const skyBands: N = Fn(([p]: N[]) => {
  const uv = cityUv(p)
  const roof = maps.rooftop.sample(uv)
  const low = maps.horizon.sample(uv)
  const k = p.y.sub(maps.terrain.sample(uv).r).div(roof.r.mul(255).max(3))
  const ground = vec2(low.r, low.b)
  const open = mix(mix(ground, vec2(low.g, roof.b), smoothstep(0, 1, saturate(k))), vec2(1, 1), smoothstep(1.2, 4, k).mul(0.7))
  return mix(vec2(1, 1), open.pow(vec2(mix(float(SKY_SQUEEZE), float(1), shadeFill))), insideCity(uv))
})

/**
 * 둘레의 볕 받는 땅과 벽에서 되비친 햇빛(해의 복사조도에 대한 몫). 볕 든 광장 옆의 그늘은 밝고 깊은 골목의 그늘은 어둡다.
 * 구운 지도가 닿지 않는 도시 밖은 트인 땅의 값으로 둔다.
 */
export const sunBounce: N = Fn(([p]: N[]) => {
  const uv = cityUv(p)
  const b = maps.bounce.sample(uv).rgb.dot(vec3(world.ceiling)).mul(1.5)
  return mix(world.sunDir.y.max(0), b, insideCity(uv))
})

/**
 * 밤 불빛의 2차 효과 스위치. 처음 값은 기기 단계가 정하고(shared/lib/device.ts의 night) 실행 중에 바꿔 볼 수 있다. 0이면 끈다.
 * shopHue = 가게와 간판의 불빛에 자리마다 다른 색, signBand = 가게가 늘어선 길가 저층 벽의 간판 띠 불빛, farCore = 먼 등의 일부를 밝은 심지로,
 * townFill = 둘레의 거리에서 되비쳐 벽 전체에 닿는 옅은 빛, streaks = 큰길을 흐르는 차의 빛줄기, sheen = 젖지 않은 길바닥에 번진 불빛의 윤기,
 * glints = 등과 간판이 길바닥에 길쭉하게 비친 줄과 간판 둘레의 번짐(night/lib/glint-streaks.ts),
 * gloss = 차창과 도장에 비친 거리의 불빛
 */
export const nightFx = world.nightFx

/** 해질녘에 불빛을 더 켜는 몫. 해질녘의 노출은 밤의 1/3이라 밤의 세기 그대로면 불빛이 화면에서 묻힌다 */
const DUSK_LIFT = 12

/**
 * 불빛의 세기(0 = 낮, 1 = 밤). world.night 대신 곱한다. 해질녘(night 0.75)에는 3배로, 노출이 닫힌 만큼(3.2배)을 거의 되돌린다.
 * 사진의 해질녘은 창과 도로의 불빛이 화면을 채운다(aerial_20)
 */
export const lampsOn: N = world.night.mul(world.night.oneMinus().mul(DUSK_LIFT).add(1))

/**
 * 가게와 간판이 둘레에 주는 빛의 색. 간판마다 색이 달라 상가 거리의 바닥과 벽이 붉고 푸르게 물든다.
 * 그림을 새로 묶지 않으려고 자리(동, 남)의 부드러운 함수로 정한다(연출값). 25m 안팎마다 색이 바뀐다.
 * crowd = 가게가 늘어선 정도(0~1). 가게가 드문 골목은 물들이지 않는다. 물들이면 빈 아스팔트에 무지개가 깔린다
 */
const shopTint = (p: N, crowd: N): N => {
  const a = sin(p.x.mul(0.11).add(sin(p.y.mul(0.067)).mul(1.7)))
  const b = sin(
    p.y
      .mul(0.13)
      .add(sin(p.x.mul(0.053)).mul(2.1))
      .add(1.3),
  )
  // 색상환을 한 바퀴쯤 돈다. 흰 형광등 빛에 간판의 색이 얹힌 정도로만 물들인다. 다 물들이면 바닥에 무지개가 깔린다
  const hue = cos(vec3(0, 2.094, 4.189).add(a.add(b).mul(1.6)))
    .mul(0.5)
    .add(0.5)
  const vivid = smoothstep(-0.5, 0.7, a.mul(b)).mul(0.55).mul(crowd)
  // 초록 간판은 드물다. 초록 쪽을 덜어 바닥이 풀빛으로 물들지 않게 한다
  return mix(vec3(1, 0.8, 0.6), hue.mul(vec3(1.55, 1.1, 1.5)).add(0.12), vivid.mul(nightFx.shopHue))
}

/**
 * 등의 색. 큰 동네마다 주백색과 노란 나트륨등이 갈린다(연출값).
 * 지면의 빛 웅덩이와 night 기능의 등불이 같은 색이어야 하므로 자리(동, 남)만으로 정한다.
 */
export const lampTint = (p: N): N => {
  const a = sin(p.x.mul(0.0031).add(sin(p.y.mul(0.0023)).mul(1.7)))
  const b = sin(
    p.y
      .mul(0.0037)
      .add(sin(p.x.mul(0.0019)).mul(2.1))
      .add(1.3),
  )
  const k = a.add(b)
  // 사진의 밤 시가지는 주택가가 짙은 주황(나트륨등), 큰길이 금빛이다. 옅은 색으로 두면 노출을 곱한 뒤 모두 흰빛으로 찬다
  return mix(mix(vec3(1, 0.42, 0.1), vec3(1, 0.57, 0.2), smoothstep(-0.9, -0.2, k)), vec3(1, 0.82, 0.56), smoothstep(0.8, 1.5, k))
}

/** 가로등 바로 밑의 복사조도. 노출을 곱하면 아스팔트가 화면 값 0.4쯤이라 하늘에서 본 큰길이 금빛 띠로 이어진다 */
const STREET_LEVEL = 0.052
/** 가게 앞의 복사조도. 간판이 층마다 걸려 있어 벽의 위쪽까지(8m마다 1/e) 닿는다 */
const SHOP_LEVEL = 0.024
/** 가로등 빛 가운데 지붕 높이까지 닿는 몫 */
const REACH_HIGH = 0.12
/** 등불 빛(복사조도 x 노출)이 화면에서 이 값의 절반을 넘지 못하게 누르는 무릎. 흰 벽(반사율 0.7)이 0.9쯤에서 멈춘다 */
const LAMP_KNEE = 5

/**
 * 밤에 가로등(r), 가게(g), 투광등과 차(b)의 불빛이 지면 가까이에 주는 빛(복사조도). 누르지 않은 값이다.
 * scripts/web/bake_lamps.py가 구운 지도에 색과 세기를 준다(연출값). h = 땅에서의 높이(m), deck = 도로 면인지
 */
const lampRaw: N = Fn(([p, h, deck]: N[]) => {
  const uv = cityUv(p)
  const l = maps.lamps.sample(uv).rgb
  const e = l.mul(l).toVar()
  // 등 밑의 빛은 7m마다 1/e로 줄지만, 둘레에서 되비치고 흩어진 몫은 지붕까지 닿는다. 그 몫이 없으면 불빛 사이의 지붕과 벽 윗부분이 새까맣다
  const tint = lampTint(p.xz).toVar()
  // 길게 노출한 사진의 큰길은 벽보다 짙은 호박색이다. 옅은 색은 색 보정에서 흰빛으로 빠진다
  const street = mix(tint, tint.mul(tint), deck.mul(0.8))
    .mul(e.r.mul(STREET_LEVEL))
    .mul(exp(h.div(-7)).max(exp(h.div(-40)).mul(REACH_HIGH)))
  const shop = shopTint(p.xz, smoothstep(0.2, 0.65, l.g))
    .mul(e.g.mul(SHOP_LEVEL))
    .mul(exp(h.div(-8)))
  const flood = vec3(1, 0.9, 0.74)
    .mul(e.b.mul(0.02))
    .mul(exp(h.div(-9)))
  return street.add(shop).add(flood).mul(lampsOn).mul(insideCity(uv))
})

/** 땅에서의 높이(m) */
export const aboveGround = (p: N): N => p.y.sub(maps.terrain.sample(cityUv(p)).r).max(0)

/** 밝기가 화면에서 knee에 가까워질수록 누른다(색은 그대로) */
export const softCap = (c: N, knee: number): N =>
  c.div(
    c
      .dot(vec3(0.2126, 0.7152, 0.0722))
      .mul(world.exposure)
      .div(knee)
      .add(1),
  )

/** 밤 불빛의 복사조도. 등 바로 밑은 노출을 곱하면 흰 벽과 흰 차가 민무늬 흰색으로 차므로 눌러 둔다. 반사율을 모르는 곳(거울 반사, 바다, 구역)이 읽는다 */
export const lampLight: N = Fn(([p]: N[]) => softCap(lampRaw(p, aboveGround(p), float(0)), LAMP_KNEE))

/** 등불을 받은 면이 화면에서 넘지 못하는 밝기. 흰 벽이 여기에서 멈추고, 검은 아스팔트는 거의 눌리지 않아 하늘에서 본 큰길이 금빛 띠로 남는다 */
const LIT_KNEE = 0.6
/** 둘레의 거리에서 되비친 빛을 모으는 거리(m)와 세기, 높이에 따라 줄어드는 길이(m) */
const FILL = { step: 46, level: 0.0085, fall: 75 }

/**
 * 둘레의 거리와 가게에서 되비쳐 벽 전체에 닿는 옅은 빛(복사조도).
 * 등불의 빛은 7m마다 1/e로 줄어 고층의 벽이 새까맣고 창만 떠 보였다. 사진의 밤 시가지는 벽의 색과 면이 읽힌다(건물 칸 L* 29.7).
 * 등불 지도를 둘레 네 곳에서 읽는다. 그림을 새로 묶지 않는다
 */
const townFill: N = Fn(([p, up, h]: N[]) => {
  const out = vec3(0).toVar()
  If(world.night.mul(nightFx.townFill).greaterThan(0.001), () => {
    const uv = cityUv(p).toVar()
    const tap = (x: number, z: number): N => {
      const l = maps.lamps.sample(cityUv(p.add(vec3(x * FILL.step, 0, z * FILL.step)))).level(0).rgb
      return l.mul(l)
    }
    const e = tap(1, 0.4).add(tap(-0.4, 1)).add(tap(-1, -0.4)).add(tap(0.4, -1)).mul(0.25)
    // 가로등은 제 색으로, 가게와 창에서 나온 빛은 차가운 흰빛으로 되비친다
    const c = mix(lampTint(p.xz), vec3(1, 0.95, 0.9), 0.35)
      .mul(e.r)
      .add(vec3(0.5, 0.72, 0.95).mul(e.g.add(e.b.mul(0.5))))
    // 빛이 아래에서 온다. 지붕은 이웃 벽에서 되비친 몫만 받는다
    const side = mix(float(1), float(0.2), up.max(0))
    out.assign(
      c
        .mul(FILL.level)
        .mul(exp(h.div(-FILL.fall)))
        .mul(side)
        .mul(lampsOn)
        .mul(insideCity(uv))
        .mul(nightFx.townFill),
    )
  })
  return out
})

/**
 * 길바닥의 윤기. heights = 비치는 불빛의 높이(m: 가게 앞, 간판, 가로등, 큰길의 등)와 몫, far = 비친 자리까지의 거리에 따라 옅어지는 길이(m),
 * level = 등 하나의 세기, cap = 화면에서 넘지 못하는 밝기
 */
const SHEEN = {
  taps: [
    [2.6, 0.3],
    [5, 0.32],
    [9, 0.26],
    [14, 0.12],
  ],
  far: 90,
  street: 0.0011,
  shop: 0.0012,
  flood: 0.0005,
  cap: 0.7,
} as const

/**
 * 젖지 않은 아스팔트와 보도에 비친 불빛(발광으로 더할 값). 거친 면도 비스듬히 보면 등과 간판을 시선 쪽으로 길게 늘여 비춘다.
 * 화면 공간 반사는 0단계에만 있고 화면 밖과 먼 곳의 불빛을 모른다. 이것은 구운 등불 지도를 거울에 비친 자리에서 읽어 거리와 단계를 가리지 않는다:
 * 높이 H의 등은 (눈까지의 수평 거리 / 눈 높이) x H만큼 더 간 자리에 서 있다. 하늘에서는 그 거리가 짧아 등 곁의 노면이 빛나는 것으로 이어진다.
 * up = 법선의 위쪽 성분, h = 땅에서의 높이(도로 면은 0)
 */
export const lampSheen: N = Fn(([p, up, h]: N[]) => {
  const out = vec3(0).toVar()
  // 지붕과 차 위에는 주지 않는다. 등불 지도는 땅의 것이다
  const flat = smoothstep(0.8, 0.96, up)
    .mul(smoothstep(1.3, 0.6, h))
    .toVar()
  If(world.night.mul(nightFx.sheen).mul(flat).greaterThan(0.001), () => {
    const view = p.sub(cameraPosition).toVar()
    const away = view.xz.length().max(0.5).toVar()
    const above = view.y.negate().max(0.4).toVar()
    const dir = view.xz.div(away).toVar()
    // 화소 하나가 덮는 길이로 밉을 고른다. 먼 노면은 평균으로 넘어가 반짝이지 않는다
    const lod = log2(away.mul(away).div(above).div(4000).max(1)).min(5).toVar()
    const sum = vec3(0).toVar()
    for (const [height, share] of SHEEN.taps) {
      const reach = away.div(above).mul(height).min(260).toVar()
      const q = p.xz.add(dir.mul(reach)).toVar()
      const l = maps.lamps
        .sample(q.add(CITY_SIZE / 2).div(CITY_SIZE))
        .level(lod)
        .rgb.toVar()
      const e = l.mul(l).toVar()
      sum.addAssign(
        lampTint(q)
          .mul(e.r.mul(e.r).mul(SHEEN.street))
          .add(shopTint(q, smoothstep(0.1, 0.5, l.g)).mul(e.g.mul(e.g).mul(SHEEN.shop)))
          .add(vec3(1, 0.93, 0.82).mul(e.b.mul(SHEEN.flood)))
          .mul(share)
          .div(reach.div(SHEEN.far).add(1)),
      )
    }
    const cos = above.div(view.length())
    const fresnel = cos.oneMinus().pow(4).mul(0.94).add(0.06)
    out.assign(
      softCap(sum.mul(fresnel), SHEEN.cap)
        .mul(flat)
        .mul(lampsOn)
        .mul(insideCity(cityUv(p)))
        .mul(nightFx.sheen),
    )
  })
  return out
})

/** 매끈한 면에 비친 거리의 불빛이 화면에서 갖는 밝기(등, 가게)와 불빛을 읽는 거리(m) */
const GLOSS = { street: 1.6, shop: 2.6, at: [9, 24] } as const

/**
 * 차창과 도장처럼 매끈한 면에 비친 거리의 불빛(휘도). p = 자리, r = 되비친 방향. 프레넬은 부르는 쪽이 곱한다.
 * 반사에 쓰는 하늘 그림에는 밤의 거리가 없어 차창이 새까맣다. 되비친 쪽의 등불 지도를 읽고, 방위마다 등 하나하나의 줄로 가른다
 */
export const lampGloss: N = Fn(([p, r]: N[]) => {
  const out = vec3(0).toVar()
  If(world.night.mul(nightFx.gloss).greaterThan(0.001), () => {
    const flat = r.xz.div(r.xz.length().max(0.05)).toVar()
    const sum = vec3(0).toVar()
    for (const d of GLOSS.at) {
      const q = p.xz.add(flat.mul(d)).toVar()
      const l = maps.lamps
        .sample(q.add(CITY_SIZE / 2).div(CITY_SIZE))
        .level(0)
        .rgb.toVar()
      const e = l.mul(l)
      sum.addAssign(
        lampTint(q)
          .mul(e.r.mul(GLOSS.street / 2))
          .add(shopTint(q, smoothstep(0.1, 0.5, l.g)).mul(e.g.mul(GLOSS.shop / 2))),
      )
    }
    // 등과 간판은 지평선 위 5~35도에 있다. 그 밑은 불빛을 받은 노면이 옅게 비친다
    const up = r.y
    const band = smoothstep(-0.02, 0.1, up).mul(smoothstep(0.35, 0.75, up).oneMinus())
    const turn = flat.x.mul(9.7).add(flat.y.mul(13.1)).add(up.mul(3))
    const spots = sin(turn)
      .mul(0.5)
      .add(0.5)
      .pow(5)
      .mul(2.2)
      .add(sin(turn.mul(2.7).add(1.1)).mul(0.5).add(0.5).pow(7))
    out.assign(sum.mul(band.mul(spots).add(0.05)).mul(lampsOn.min(1.5)).div(world.exposure))
  })
  return out
})

/**
 * 밤 불빛을 받은 면의 빛(발광으로 더할 값). albedo = 반사율, up = 법선의 위쪽 성분.
 * 등불은 위와 옆에서 온다. 면의 방향을 가리지 않고 주면 등 밑의 흰 차와 벽이 민무늬로 뜬다. 윗면은 다 받고 옆면은 2/3, 밑면은 1/3만 받는다.
 * 등은 5~10m 높이에 있어 그보다 높은 지붕에는 닿지 않는다. 지붕까지 밝히면 하늘에서 본 주택가가 낮처럼 뜬다.
 * deck = 1이면 도로 면이다. 고가도로와 다리의 등은 그 위에 서 있으므로 땅에서의 높이로 줄이지 않는다
 */
export const litByLamps: N = Fn(([p, up, albedo, deck]: N[]) => {
  const out = vec3(0).toVar()
  // 낮에는 등불 지도를 읽지 않는다
  If(world.night.greaterThan(0.001), () => {
    const h = aboveGround(p).mul(deck.oneMinus()).toVar()
    const roof = up.max(0).mul(smoothstep(4.5, 9, h))
    const e = lampRaw(p, h, deck)
      .mul(mix(up.mul(0.35).add(0.65), float(0.14), roof))
      .add(townFill(p, up, h))
    out.assign(softCap(e.mul(albedo).div(Math.PI), LIT_KNEE).add(lampSheen(p, up, h)))
  })
  return out
})

/** 밤 창 불빛의 배율. 1이면 2차 전의 밝기다(하늘 화각에서 창이 화면 값 1~5로 흰빛이었다) */
const WINDOW_LEVEL = 0.62

/** 창마다의 불빛: 차가운 흰빛, 주백색, 전구색, 노란 등. 우리나라 아파트는 흰 등이 절반을 넘는다 */
const lampOf = (k: N): N =>
  select(k.lessThan(0.3), vec3(0.78, 0.9, 1), select(k.lessThan(0.58), vec3(1, 0.93, 0.8), select(k.lessThan(0.88), vec3(1, 0.71, 0.38), vec3(1, 0.5, 0.18))))

/**
 * 밤에 불이 켜진 창의 색 x 밝기. 불 켜진 방 하나가 0.25~1.25이다.
 * room = 방을 한 칸으로 센 벽 위의 자리(소수), footprint = 화소 하나가 덮는 방의 수, share = 켜진 비율, office = 1이면 층마다 흰 띠로 켜진다.
 * 방이 화소보다 작아지면 두 배씩 묶은 칸의 난수로 넘어간다. 비율로 고르게 칠하면 건물이 통째로 빛나고, 칸을 켜고 끄면 얼룩이 진다.
 */
export const windowLight: N = Fn(([room, footprint, key, share, office]: N[]) => {
  const out = vec3(0).toVar()
  If(world.night.greaterThan(0.001), () => {
    const level = log2(footprint.mul(1.5).max(1)).toVar()
    const lo = floor(level).toVar()
    const cell = (l: N): N => {
      const at = floor(room.div(l.exp2())).toVar()
      const salt = uint(key)
        .add(uint(l).mul(uint(131)))
        .toVar()
      const h = hash3(uvec3(uint(at.x.add(8192)), uint(at.y.add(4096)), salt)).toVar()
      const storey = hash3(uvec3(uint(at.y.add(4096)), uint(floor(at.x.div(5)).add(8192)), salt.add(uint(977)))).toVar()
      const lit = mix(share, select(storey.x.lessThan(share), float(0.68), float(0.05)), office)
      const alone = select(h.x.lessThan(lit), mix(h.y.mul(h.y).add(0.25), h.y.mul(0.2).add(0.12), office), float(0))
      const crowd = share.mul(mix(h.x.pow(4).mul(5), storey.x.pow(4).mul(2.6).mul(h.x.add(0.3)), office)).mul(0.58)
      const tone = mix(lampOf(h.z), mix(vec3(0.9, 0.96, 1), vec3(1, 0.92, 0.78), storey.y), office)
      return select(l.lessThan(0.5), alone, crowd).mul(mix(tone, vec3(1, 0.83, 0.62), l.mul(0.12).min(0.5)))
    }
    // 노출을 곱하면 창이 모두 흰빛으로 찬다. 조금 낮추고 색을 짙게 해 전구색과 주백색이 갈리게 한다
    const w = mix(cell(lo), cell(lo.add(1)), level.sub(lo)).toVar()
    out.assign(mix(w, w.mul(w).div(w.dot(vec3(1 / 3)).max(1e-4)), 0.6).mul(WINDOW_LEVEL))
  })
  return out
})

/** 켜진 간판이 화면에서 갖는 밝기(노출을 곱한 뒤의 선형값, 흰 간판 기준). 구역 간판(zones의 LAMPS_AT.sign x 600nit)과 같은 자릿수다 */
const SIGN_AT = 4.2
/** 간판 띠의 불빛이 화면에서 갖는 밝기와, 띠가 칸 높이에서 차지하는 몫 */
const BAND_AT = 1.5
const STRIP = 0.38

/**
 * 밤에 켜진 간판의 발광. raw = 간판 그림의 색(0~1), lot = 간판마다 다른 값(0~1).
 * 노출은 장소마다 다르므로 장면 단위가 아니라 화면에서의 밝기로 정한다. 그러지 않으면 노출이 열린 곳에서 간판이 하얗게 찬다.
 * 그림의 제곱을 섞어 색을 짙게 한다. 다섯에 하나는 꺼져 있다
 */
export const signGlow = (raw: N, lot: N): N =>
  raw
    .mul(raw)
    .mul(0.45)
    .add(raw.mul(0.55))
    .mul(select(lot.lessThan(0.8), lot.mul(0.6).add(0.55), float(0)))
    .mul(float(SIGN_AT).div(world.exposure))

/**
 * 가게가 늘어선 길가의 저층 벽에 얹는 간판 띠의 불빛(발광). 간판 형상은 가까운 타일 단계에만 있어, 그 밖에서는 상가 거리가 색으로 읽히지 않는다.
 * 타일 단계가 바뀌는 거리는 화질과 기기마다 달라 거리로 켜지 않는다. 칸이 화면에서 작아지면 켠다(칸 하나가 12화소쯤일 때부터).
 * 층마다 창 위의 띠(간판이 걸리는 자리)가 칸마다 다른 색으로 빛나고, 칸이 화소보다 작아지면 화소만 한 묶음의 평균으로 넘어간다.
 * 그 거리에서는 진짜 간판도 몇 화소라 겹쳐도 간판이 더 있는 것으로 보인다.
 * cell = 벽 위의 칸(열, 층), footprint = 화소 하나가 덮는 칸 수, up = 벽 밑에서의 높이(m), front = 벽 앞 땅의 자리
 */
export const signBand: N = Fn(([cell, footprint, key, up, front]: N[]) => {
  const out = vec3(0).toVar()
  const on = smoothstep(0.05, 0.14, footprint).mul(nightFx.signBand).mul(world.night)
  If(on.greaterThan(0.001).and(up.lessThan(15)), () => {
    // 가게 빛(G)이 고인 자리의 벽에만 준다. 값은 세기의 제곱근이다
    const shops = smoothstep(0.12, 0.42, maps.lamps.sample(cityUv(front)).level(0).g)
    const size = floor(log2(footprint.mul(1.5).max(1))).exp2()
    const at = floor(cell.div(size)).toVar()
    const h = hash3(uvec3(uint(at.x.add(8192)), uint(at.y.add(4096)), uint(key).add(uint(613)))).toVar()
    const hue = cos(vec3(0, 2.094, 4.189).add(h.y.mul(6.283)))
      .mul(0.5)
      .add(0.5)
    // 넷에 하나는 흰 간판, 나머지는 붉고 푸르고 노란 간판
    const tone = mix(vec3(1, 0.95, 0.85), hue.mul(1.4).add(0.1), smoothstep(0.22, 0.3, h.z))
    const lit = select(h.x.lessThan(0.6), h.x.mul(0.9).add(0.6), float(0))
    // 창 위의 띠. 칸이 화소에 가까워지면 띠가 칸에서 차지하는 몫으로 넘어간다
    const fy = cell.y.fract()
    const strip = mix(smoothstep(0.56, 0.62, fy).mul(smoothstep(1, 0.95, fy)), float(STRIP), smoothstep(0.3, 0.9, footprint))
    const band = smoothstep(2.4, 3.6, up).mul(smoothstep(15, 8, up))
    out.assign(tone.mul(lit).mul(strip).mul(band).mul(shops).mul(on).mul(float(BAND_AT).div(world.exposure)))
  })
  return out
})

/** 어느 높이의 공기가 햇빛을 받는지. 부드러운 경계로 충분하다. */
const airLit = (p: N): N => {
  const uv = cityUv(p)
  const s = maps.shade.sample(uv)
  const top = maps.terrain.sample(uv).r.add(farCeiling(s))
  return mix(float(1), smoothstep(top.sub(25), top.add(25), p.y), insideCity(uv))
}

const HAZE_STEPS = 6
/** 도시 불빛을 받는 공기를 따라가는 거리(m)와 그 두께 */
const GLOW_REACH = 15000
const GLOW_STEPS = 4

/**
 * 도시 불빛이 비춘 공기. 하늘도 이 식을 지나므로 도심 위는 밝고 바다 위는 어두운 밤하늘이 저절로 나온다.
 * 330km를 여섯으로 나눈 해무의 걸음으로는 도시를 건너뛰어, 가까운 15km만 따로 잘게 걷는다.
 */
const cityGlow: N = Fn(([eye, dir, len, jitter]: N[]) => {
  const out = vec3(0).toVar()
  If(world.skyglow.greaterThan(0), () => {
    const reach = len.min(GLOW_REACH).toVar()
    let sum: N = float(0)
    for (let i = 0; i < GLOW_STEPS; i++) {
      // 가까울수록 촘촘히 걷는다
      const t = jitter.add(i).div(GLOW_STEPS).toVar()
      const q = eye.add(dir.mul(reach.mul(t).mul(t)))
      const uv = cityUv(q)
      const g = maps.glow.sample(uv).level(0).r
      sum = sum.add(
        g
          .mul(g)
          .mul(exp(q.y.max(0).div(-420)))
          .mul(insideCity(uv))
          .mul(t),
      )
    }
    out.assign(
      vec3(1, 0.76, 0.57).mul(
        sum
          .mul(2 / GLOW_STEPS)
          .mul(reach.div(GLOW_REACH))
          .mul(world.skyglow),
      ),
    )
  })
  return out
})

/** dir 쪽 수평선의 공기색(공기를 끝까지 지난 시선이 닿는 빛). 하늘의 아랫단과 같은 색이다 */
export const airColor = (dir: N): N => {
  // 해가 있는 쪽을 1, 반대쪽을 0으로 본 방위
  const w = dir.xz.div(dir.xz.length().max(1e-4)).dot(world.air.toward).mul(0.5).add(0.5).saturate()
  return vec3(world.air.far)
    .add(vec3(world.air.side).mul(w))
    .add(vec3(world.air.glow).mul(w.pow(5)))
    .max(0)
}

/**
 * 낮은 공기를 len(m)만큼 지나온 빛. 유리에 비친 먼 것처럼 시선을 나눠 걸을 수 없는 곳의 어림이다.
 * 길이 모두 흰 해무 층 안이고 볕이 든 것으로 친다. 화면의 공기 원근(applyHaze)과 같은 두 성분, 같은 수평선 색을 쓴다
 */
export const throughAir = (color: N, dir: N, len: N): N => {
  const T = exp(vec3(world.clearAir).add(world.haze).mul(len).negate())
  return color.mul(T).add(airColor(dir).mul(T.oneMinus()))
}

/**
 * 공기 원근. 화면마다 한 번, 카메라(eye)에서 물체(p)까지 시선을 따라가며 더한다.
 * 두 성분이다: 어디에나 있는 맑은 공기(파란 쪽을 더 흩는다)와 700m 아래에 깔린 흰 해무(윗면만 부드럽다). jitter는 0~1의 화면 잡음.
 */
export const applyHaze = (color: N, eye: N, p: N, jitter: N): N => {
  const d = p.sub(eye).toVar()
  const len = d.length().max(0.01).toVar()
  const dir = d.div(len)
  let weight: N = float(0)
  let lit: N = float(0)
  for (let i = 0; i < HAZE_STEPS; i++) {
    const q = eye.add(d.mul(jitter.add(i).div(HAZE_STEPS)))
    const w = smoothstep(480, 920, q.y).oneMinus().add(1e-4)
    weight = weight.add(w)
    lit = lit.add(w.mul(airLit(q)))
  }
  // 맑은 공기는 높이와 상관없이 깔려 있고 파란 쪽을 더 흩는다. 흰 해무는 낮은 층에만 있다
  const T = exp(
    vec3(world.clearAir)
      .add(world.haze.mul(weight.div(HAZE_STEPS)))
      .mul(len)
      .negate(),
  )
  // 그늘 속 공기는 해를 흩지 못해 어둡다. 산 그늘에 든 골짜기가 뿌옇게 뜨지 않는다
  const inscatter = airColor(dir).mul(mix(world.air.shade, float(1), lit.div(weight)))
  return color
    .mul(T)
    .add(inscatter.mul(T.oneMinus()))
    .add(cityGlow(eye, dir, len, jitter))
}
