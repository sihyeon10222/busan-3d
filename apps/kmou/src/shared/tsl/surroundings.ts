import { hash3 } from './math'
import {
  Fn,
  If,
  cameraPosition,
  dot,
  exp,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  normalize,
  reflect,
  saturate,
  select,
  sin,
  smoothstep,
  uint,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from './tsl'
import { LAMP_COLOR, LAMP_FULL, LAMP_GAIN, areaUv, bakedSun, insideArea, maps, windowLight, world } from './world'

/** 윤곽을 찾아 걷는 거리(m). 지붕 그림은 둘레 28m로 넓혀 둔 것이라 더 가까이를 읽으면 제 건물이 앞을 막는다 */
const STEPS = [34, 58, 98, 167, 284, 480]
/** 비친 땅의 평균 반사율(길, 보도, 풀) */
const GROUND = [0.13, 0.125, 0.1] as const

/**
 * 매끈한 면이 r 쪽으로 비추는 둘레: 맞은편 건물과 언덕의 윤곽, 볕 든 땅, 밤의 창과 가로등이 비춘 길.
 * 화면 반사(SSR)는 화면 밖과 먼 곳을 모르고 환경맵에는 하늘과 바다뿐이라, 이것이 없으면 멀어진 유리와 차가 모두 하늘만 비춘다.
 * 반환: (휘도, 하늘을 가린 몫). 이미 묶인 범위 그림만 읽는다
 */
export const surroundings: N = Fn(([P, r]: N[]) => {
  const flat = max(r.xz.length(), 0.02).toVar()
  const ahead = r.xz.div(flat).toVar()
  const slope = r.y.div(flat).toVar()
  const hit = float(0).toVar()
  const at = vec3(P).toVar()
  const far = float(0).toVar()
  const roof = float(0).toVar()
  for (const s of STEPS) {
    const q = vec3(P.x.add(ahead.x.mul(s)), P.y.add(slope.mul(s)), P.z.add(ahead.y.mul(s)))
    const uv = areaUv(q)
    const land = maps.terrain.sample(uv).level(0).r.toVar()
    const tall = maps.rooftop.sample(uv).level(0).r.mul(255).toVar()
    // 넓힌 지붕의 가장자리는 낮게 번져 있다. 여러 층인 것만 벽으로 친다
    const top = land.add(tall.mul(smoothstep(3, 8, tall)))
    const seen = smoothstep(-0.02, 0.02, top.sub(q.y).div(s)).mul(insideArea(uv)).toVar()
    If(hit.lessThan(0.5).and(seen.greaterThan(hit)), () => {
      hit.assign(seen)
      at.assign(q)
      far.assign(s)
      roof.assign(tall)
    })
  }
  const up = vec3(world.hazeSky)
    .div(vec3(0.66, 0.84, 1))
    .toVar()
  const sun = vec3(world.sunLight).mul(world.sunUp).toVar()
  const facing = saturate(ahead.negate().dot(world.sunDir.xz)).toVar()
  // 벽: 층마다의 창 띠가 어둡게 갈린다
  const along = at.x.mul(ahead.y).sub(at.z.mul(ahead.x)).toVar()
  const floorAt = maps.terrain.sample(areaUv(at)).level(0).r.toVar()
  const storey = at.y.sub(floorAt).div(3.4).toVar()
  const glazed = smoothstep(0.32, 0.4, fract(storey))
    .mul(smoothstep(0.86, 0.94, fract(storey)).oneMinus())
    .mul(smoothstep(0.1, 0.2, fract(along.div(3.6))))
    .mul(smoothstep(0.9, 0.98, fract(along.div(3.6))).oneMinus())
  const wall = mix(vec3(0.42, 0.4, 0.37), vec3(0.07, 0.08, 0.09), glazed.mul(smoothstep(120, 500, far).oneMinus())).mul(
    up.mul(0.75).add(sun.mul(facing).mul(0.75 / Math.PI)),
  )
  const hill = vec3(0.045, 0.06, 0.028).mul(up.add(sun.mul(facing.mul(0.6).add(0.2)).div(Math.PI)))
  const built = smoothstep(3, 8, roof).mul(step01(at.y.sub(floorAt), roof))
  const rooms = windowLight(vec2(along.div(3.6), storey), float(0.6), uint(41), float(0.34), float(0.2)).mul(0.005)
  const seen = mix(hill, wall, built).add(rooms.mul(built).mul(world.night)).toVar()

  // 아래로 향한 반사는 앞의 땅에 닿는다. 닿는 자리의 볕과 가로등을 그림에서 읽는다
  const drop = max(P.y.sub(maps.terrain.sample(areaUv(P)).level(0).r), 0.3)
  const reach = min(drop.div(max(slope.negate(), 0.004)), 420).toVar()
  const g = vec3(P.x.add(ahead.x.mul(reach)), 0, P.z.add(ahead.y.mul(reach))).toVar()
  const guv = areaUv(g).toVar()
  const shade = maps.shade.sample(guv).level(2).toVar()
  const open = smoothstep(0.03, 0.12, mix(shade.r, shade.g, world.highSun)).oneMinus()
  const l = maps.lamps.sample(guv).level(0).r
  const ground = vec3(...GROUND)
    .mul(up.mul(shade.b.mul(0.8).add(0.1)).add(sun.mul(max(world.sunDir.y, 0)).mul(open).div(Math.PI)))
    .add(
      vec3(...LAMP_COLOR)
        .mul(l.mul(l))
        .mul(LAMP_FULL * LAMP_GAIN)
        .mul(world.lamps)
        .mul(0.11),
    )
  const below = smoothstep(-0.012, 0.012, slope)
    .oneMinus()
    .mul(smoothstep(0.25, 0.9, maps.terrain.sample(guv).level(0).r))
    .mul(insideArea(guv))
    .toVar()
  // 땅보다 먼저 벽에 닿으면 벽이다
  const first = select(far.greaterThan(0).and(far.lessThan(reach)), hit, float(0)).toVar()
  const wallShare = mix(hit, first, below).toVar()
  const cover = max(wallShare, below).toVar()
  return vec4(mix(ground, seen, wallShare.div(max(cover, 1e-3)).min(1)), cover)
})

const step01 = (y: N, top: N): N => smoothstep(top.sub(1), top.add(1), y).oneMinus()

/**
 * 유리에 비친 해. 판유리는 저마다 조금씩 기울고 휘어 있어, 먼 건물에서는 창 몇 장만 눈부시게 번쩍이고 걸으면 다른 창으로 옮겨 간다.
 * 멀수록 한 화소에 여러 창이 들어오므로 번쩍이는 각을 넓힌다. key = 창마다 다른 값(없으면 자리에서 만든다)
 */
export const sunGlint = (P: N, n: N, view: N, key: N = null): N => {
  const cell = floor(vec3(P.x.div(1.7), P.y.div(1.7), P.z.div(1.7)))
  const h = key
    ? hash3(uvec3(uint(key.mul(255).round()), uint(7), uint(3)))
    : hash3(uvec3(uint(cell.x.add(4096)), uint(cell.y.add(4096)), uint(cell.z.add(4096))))
  const bent = normalize(n.add(h.sub(0.5).mul(0.05)))
  const r = reflect(view, bent)
  const d = P.sub(cameraPosition).length()
  const spread = mix(float(0.013), float(0.04), smoothstep(150, 1800, d)).toVar()
  const c = dot(r, vec3(world.sunDir))
  const f = pow5(saturate(dot(n, view).abs().oneMinus()))
    .mul(0.92)
    .add(0.08)
  const strength = exp(c.sub(1).div(spread.mul(spread)).mul(1))
    .mul(f)
    .mul(0.32)
    .div(spread.mul(spread))
  const lit = vec3(world.sunLight).mul(strength).mul(world.sunUp).mul(world.night.oneMinus()).mul(bakedSun(P))
  // 노출 뒤에 이만큼이면 이미 하얗게 타서 번진다
  // 물에 비칠 때(눈이 수면 아래로 뒤집혔을 때)는 물결이 길게 펴 바다에 주황 기둥이 서므로 낮게 자른다
  return min(lit, vec3(select(cameraPosition.y.lessThan(-0.5), float(5), float(70))).div(world.exposure))
}

const pow5 = (x: N): N => {
  const q = float(x).mul(x).toVar()
  return q.mul(q).mul(x)
}

/** 판유리의 휨. 비친 벽의 곧은 선이 물결친다 */
export const paneWarp = (P: N): N =>
  vec3(
    sin(P.y.mul(2.3).add(P.x.mul(1.1))).add(sin(P.z.mul(1.9).add(P.y.mul(0.7)))),
    sin(P.x.mul(1.7).add(P.z.mul(1.3))),
    sin(P.y.mul(2.1).sub(P.x.mul(0.9))),
  ).mul(0.0045)
