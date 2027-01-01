import { Color, Matrix3, Texture, Vector3 } from 'three/webgpu'
import { cloudShade } from './clouds'
import { hash3 } from './math'
import {
  Fn,
  If,
  cameraPosition,
  exp,
  float,
  floor,
  log2,
  mix,
  normalWorldGeometry,
  positionWorld,
  saturate,
  select,
  smoothstep,
  texture,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  type N,
} from './tsl'

/**
 * 앱이 그리는 정사각 범위의 한 변(m)과, 부산 3D 로컬 좌표로 적은 그 가운데. campus/area.json과 같아야 한다(world.test.ts).
 * three 좌표의 원점이 이 가운데이고 전역 그림의 0행이 북쪽 끝이다.
 */
export const AREA_SIZE = 4096
export const AREA_ORIGIN = { east: 1352, north: -4300 }

/** 모든 재질이 함께 읽는 값. 시간·장소가 바뀔 때 look 기능이 갱신한다. */
export const world = {
  sunDir: uniform(new Vector3(0, 1, 0)),
  /** 해(밤에는 달)가 정면으로 비출 때의 복사조도. 구운 그늘을 곱하기 전의 값이다 */
  sunLight: uniform(new Color(1, 1, 1)),
  /** 한낮이면 1 */
  noon: uniform(0),
  /** 구운 그늘 가운데 무엇을 읽을지. 0 = 17:30, 1 = 한낮. 달빛은 해보다 약해 높은 해의 그늘을 함께 쓴다 */
  highSun: uniform(0),
  /** 해가 떠 있으면 1 */
  sunUp: uniform(1),
  /** 하늘빛의 세기(17:30 = 1, 해질녘은 약 0.03). 물색처럼 하늘빛을 되비추는 발광에 곱한다 */
  daylight: uniform(1),
  /** 밤 조명의 세기(가로등, 창) */
  night: uniform(0),
  /** 가로등과 밤하늘 바닥빛(tsl/lamps.ts)의 세기. 밤이면 1이고, 노출이 덜 열린 해질녘에는 더 세게 준다(look의 LAMPS) */
  lamps: uniform(0),
  /** 바다 높이의 공기가 빛을 흩는 정도(1/m) */
  haze: uniform(1e-4),
  /** 하늘빛의 온 방향 평균 휘도 x 산란색. 하늘빛의 세기를 어림하는 데 쓴다(바다) */
  hazeSky: uniform(new Color(0.12, 0.13, 0.13)),
  /** 해의 복사조도 x 산란색 / 4pi. 해의 세기를 어림하는 데 쓴다(바다) */
  hazeSun: uniform(new Color(0.17, 0.15, 0.09)),
  /** 도시 불빛이 공기에 번지는 세기(night 기능이 불빛 지도를 받으면 켜진다) */
  skyglow: uniform(0),
  /** 실시간 그림자가 닿는 거리(m) */
  shadowFar: uniform(700),
  /** 화각마다의 하늘 연출색(지평선, 6도, 25도 위)과 조명용 하늘에 곱해진 색. 물이 비추는 하늘은 뒤의 것을 나누고 앞의 것을 곱한다 */
  skyLow: uniform(new Color(1, 1, 1)),
  skyMid: uniform(new Color(1, 1, 1)),
  skyHigh: uniform(new Color(1, 1, 1)),
  skyTint: uniform(new Color(1, 1, 1)),
  exposure: uniform(2 ** 1.6),
  whiteBalance: uniform(new Matrix3()),
  /** 0 = Medium High Contrast, 1 = High Contrast */
  contrast: uniform(1),
  time: uniform(0),
}

const blank = () => new Texture()

/** 전역 그림. look·city 기능이 자료를 받으면 value를 채운다. */
export const maps = {
  /** 늦은 오후와 한낮의 그늘 천장, 지면의 하늘 보임(위 띠, 아래 띠). scripts/bake_shade.py */
  shade: texture(blank()),
  /** 둘레 지붕의 높이, 산만의 그늘 천장, 지붕 높이의 하늘 보임(위 띠, 아래 띠) */
  rooftop: texture(blank()),
  terrain: texture(blank()),
  lamps: texture(blank()),
  /** 불빛의 양을 1km 안팎으로 흐린 작은 그림. 밤 공기의 빛에 쓴다 */
  glow: texture(blank()),
  noise: texture(blank()),
  voro: texture(blank()),
}

export const areaUv = (p: N = positionWorld): N =>
  vec2(p.x, p.z)
    .add(AREA_SIZE / 2)
    .div(AREA_SIZE)

/**
 * 구운 그늘과 하늘빛을 읽는 자리. 벽의 화소가 제 건물 안쪽 칸을 읽으면 밑동에 톱니 그늘이 진다.
 * 1m(작은 판은 2m) 칸이라 벽에서 2.6m 나간 자리를 읽고, 땅과 지붕은 제자리를 읽는다.
 */
export const besideWall: N = positionWorld.add(normalWorldGeometry.mul(vec3(2.6, 0, 2.6)))

const lift = (x: N): N => x.mul(x).mul(300)

/** 범위 안이면 1. 밖에서는 그림의 가장자리 값이 늘어지므로 구운 그늘을 쓰지 않는다. */
export const insideArea = (uv: N): N => {
  const e = uv.sub(0.5).abs()
  return smoothstep(0.492, 0.499, e.x.max(e.y)).oneMinus()
}

/** 굽어 둔 그늘 천장으로 본 "해가 드는 정도"(0~1). far = 건물까지, hill = 산만. */
export const bakedSun: N = Fn(([p]: N[]) => {
  const uv = areaUv(p)
  const ground = maps.terrain.sample(uv).r.toVar()
  const s = maps.shade.sample(uv)
  const roof = maps.rooftop.sample(uv)
  const dist = p.sub(cameraPosition).length()
  const w = mix(float(0.7), float(2.5), smoothstep(300, 4000, dist))
  // 천장에 닿은 면부터 다 밝고, 그 아래로 k만큼에 걸쳐 어두워진다.
  // 천장이 0이면 그늘이 없는 땅이다. 지형 그림보다 낮게 그려진 비탈과 물가의 모래가 땅속으로 읽혀 검어지지 않게 다 밝게 둔다
  const lit = (h: N, k: N) => {
    const top = lift(h).toVar()
    return mix(float(1), smoothstep(ground.add(top).sub(k), ground.add(top), p.y.add(0.05)), smoothstep(0.02, 0.5, top))
  }
  const far = mix(lit(s.r, w), lit(s.g, w), world.highSun)
  const hill = mix(lit(roof.g, float(3)), float(1), world.highSun)
  const k = smoothstep(world.shadowFar.mul(0.78), world.shadowFar.mul(0.98), dist)
  return mix(float(1), mix(hill, far, k), insideArea(uv))
    .mul(world.sunUp)
    .mul(cloudShade(maps.noise, p, vec3(world.sunDir)))
})

/**
 * 하늘빛이 닿는 정도(0~1). x = 지평선 쪽(20도 아래), y = 그 위.
 * 지면 값에서 둘레 지붕 높이의 값으로 올라가고, 그보다 솟은 고층은 다 열린 하늘로 간다.
 */
export const skyBands: N = Fn(([p]: N[]) => {
  const uv = areaUv(p)
  const roof = maps.rooftop.sample(uv)
  const s = maps.shade.sample(uv)
  const k = p.y.sub(maps.terrain.sample(uv).r).div(roof.r.mul(255).max(3))
  const open = mix(mix(vec2(s.a, s.b), vec2(roof.a, roof.b), smoothstep(0, 1, saturate(k))), vec2(1, 1), smoothstep(1.2, 4, k).mul(0.7))
  return mix(vec2(1, 1), open, insideArea(uv))
})

/**
 * 둘레의 땅이 볕을 받는 몫(0~1). 그늘 천장 그림의 줄인 판을 읽어 30m 안팎을 평균한다. 새로 굽거나 그림을 더 묶지 않는 어림이다.
 * 넓은 그늘 한가운데에는 되비칠 볕이 없고, 볕 든 마당 옆의 그늘은 환하다
 */
export const sunnyAround: N = Fn(([p]: N[]) => {
  const uv = areaUv(p)
  const s = maps.shade.sample(uv).level(5)
  return mix(float(0.8), smoothstep(0.02, 0.2, mix(s.r, s.g, world.highSun)).oneMinus(), insideArea(uv))
})

/** 가로등의 색(3000K쯤의 LED). 푸른 밤하늘과 갈리도록 조금 더 노랗게 잡았다(연출) */
export const LAMP_COLOR = [1, 0.78, 0.5] as const
/**
 * 등의 세기(scripts/build_props.py의 power)에 곱하는 값. 등 바로 아래의 보도가 밤하늘만 받는 땅보다 열 배쯤 밝다.
 * 실제로는 백 배가 넘지만, 그대로 두면 노출을 어디에 맞춰도 등 밑은 하얗게 타고 나머지는 검다.
 */
export const LAMP_GAIN = 0.46
/** 가로등 그림(maps.lamps)의 1이 뜻하는 빛(세기 / 거리의 제곱). scripts/bake_lamps.py의 FULL과 같은 값이어야 한다 */
export const LAMP_FULL = 0.04

/** 밤에 가로등(r)과 실습선의 갑판 등(b)이 지면과 물 가까이에 주는 빛(복사조도). scripts/bake_lamps.py가 구운 그림을 읽는다 */
export const lampLight: N = Fn(([p]: N[]) => {
  const uv = areaUv(p)
  const h = p.y.sub(maps.terrain.sample(uv).r).max(0)
  const l = maps.lamps.sample(uv)
  const e = l.r
    .mul(l.r)
    .add(l.b.mul(l.b))
    .mul(LAMP_FULL * LAMP_GAIN)
  return vec3(...LAMP_COLOR)
    .mul(e)
    .mul(exp(h.div(-7)))
    .mul(world.lamps)
    .mul(insideArea(uv))
})

/** 창마다의 불빛: 차가운 흰빛, 주백색, 전구색, 노란 등. 우리나라 아파트는 흰 등이 절반을 넘는다 */
export const lampOf = (k: N): N =>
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
    out.assign(mix(cell(lo), cell(lo.add(1)), level.sub(lo)))
  })
  return out
})

/** 어느 높이의 공기가 햇빛을 받는지. 부드러운 경계로 충분하다. */
const airLit = (p: N): N => {
  const uv = areaUv(p)
  const s = maps.shade.sample(uv)
  const top = maps.terrain.sample(uv).r.add(lift(mix(s.r, s.g, world.highSun)))
  return mix(float(1), smoothstep(top.sub(25), top.add(25), p.y), insideArea(uv))
}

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
      const uv = areaUv(q)
      const g = maps.glow.sample(uv).level(0).r
      sum = sum.add(
        g
          .mul(g)
          .mul(exp(q.y.max(0).div(-420)))
          .mul(insideArea(uv))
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

/** 습한 공기가 옅어지는 높이(m, 1/e). 바다 위의 안개 낀 층은 낮다 */
const HAZE_TOP = 420
const HAZE_STEPS = 5
/** 빛줄기의 세기(1/m) */
const BEAM = 2.3e-4

export interface Air {
  /** 방향 -> 공기에 다 잠긴 먼 곳의 색(그 방위의 지평선 하늘) */
  color: N
  /** 볕이 공기에 닿는 정도를 더 자세히 재는 식(그림자 속은 0). 없으면 구운 그늘만 본다. (눈, 방향, 길이, 잡음) -> (닿은 몫, 잰 거리) */
  beams?: ((eye: N, dir: N, len: N, jitter: N) => N) | null
  /** 구름보다 높이 올라갔을 때 화면에 바로 그리는 구름. (눈, 방향, 길이, 하늘인지, 잡음, 먼 공기의 색) -> (구름의 빛, 뒤가 비치는 몫) */
  deck?: ((eye: N, dir: N, len: N, isSky: N, jitter: N, air: N) => N) | null
}

/**
 * 공기 원근. 화면마다 한 번, 카메라(eye)에서 물체(p)까지의 습한 공기를 지난다. 하늘(isSky)이면 공기층 끝까지다.
 * 멀어질수록 그 방위의 지평선 하늘색으로 물러나므로 언덕, 건너편 시가지, 배가 저마다의 깊이로 갈리고 수평선에 띠가 지지 않는다.
 * 높이 날수록 공기를 반까지 덜어 낸다(하늘에서 찍은 사진은 뿌연 몫을 걷어 내고 현상한다).
 * 해 쪽을 보면 공기 자체가 빛난다(앞으로 쏠린 산란). 그늘 속 공기는 빛나지 않는다. jitter는 0~1의 화면 잡음.
 * lights = 제 거리만큼의 공기를 이미 지나온 등불(shared/scene/light-points). 구름에만 가린다.
 */
export const applyHaze = (color: N, eye: N, p: N, isSky: N, air: Air, jitter: N, lights: N = vec3(0)): N => {
  const d = p.sub(eye).toVar()
  const dir = d.normalize().toVar()
  const low = exp(eye.y.max(0).div(-HAZE_TOP))
  // 하늘은 공기층을 끝까지 지난다. 지평선 쪽은 40km에서 멈춘다(땅이 굽는다)
  const len = select(isSky, float(HAZE_TOP * 3.2).div(dir.y.max(0.03)), d.length().max(0.01)).toVar()
  // 높이로 옅어지는 층을 비스듬히 지난 두께. 수평에 가까우면 0/0이라 급수의 첫 항으로 넘긴다
  const climb = dir.y.mul(len).div(HAZE_TOP).toVar()
  const share = select(climb.abs().lessThan(1e-3), float(1).sub(climb.mul(0.5)), exp(climb.negate()).oneMinus().div(climb))
  const thick = world.haze
    .mul(smoothstep(40, 500, eye.y).mul(-0.5).add(1))
    .mul(low)
    .mul(len)
    .mul(share.max(0))
    .toVar()
  const T = exp(thick.negate()).toVar()

  let sum: N = float(0)
  const reach = len.min(1600)
  for (let i = 0; i < HAZE_STEPS; i++) sum = sum.add(airLit(eye.add(dir.mul(reach.mul(jitter.add(i).div(HAZE_STEPS))))))
  const near = air.beams ? air.beams(eye, dir, len, jitter).toVar() : null
  // 가까운 구간은 그림자 그림으로, 그 너머는 구운 그늘로 잇는다
  const lit = (near ? mix(sum.div(HAZE_STEPS), near.x, near.y.div(len).min(1)) : sum.div(HAZE_STEPS)).toVar()
  const c = dir.dot(world.sunDir).toVar()
  const lobe = (g: number): N =>
    float((1 - g * g) / (4 * Math.PI)).div(
      float(1 + g * g)
        .sub(c.mul(2 * g))
        .pow(1.5),
    )
  const glow = vec3(world.sunLight)
    .mul(world.sunUp)
    .mul(lobe(0.76).mul(0.17).min(0.26).add(lobe(0.35).mul(0.07)))
    .mul(lit)
  const far = vec3(air.color(dir)).toVar()
  const inscatter = far.mul(lit.mul(0.18).add(0.82)).add(glow)
  const below = color
    .mul(T)
    .add(inscatter.mul(T.oneMinus()))
    .add(cityGlow(eye, dir, len, jitter))
    .add(lights)
  const deck = air.deck ? air.deck(eye, dir, len, isSky, jitter, far).toVar() : null
  const out = deck ? below.mul(deck.a).add(deck.rgb) : below
  if (!near) return out
  // 나무 사이의 빛줄기는 공기의 두께만으로는 보이지 않을 만큼 옅다. 해 쪽을 볼 때만 드러나게 더 준다(연출)
  return out.add(vec3(world.sunLight).mul(world.sunUp).mul(lobe(0.72).min(0.8)).mul(near.x).mul(near.y).mul(BEAM))
}
