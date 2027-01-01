import { DoubleSide, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { applyCityLight } from '../../city'
import { device } from '../../../shared/lib/device'
import { hash3, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  abs,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  dFdx,
  dFdy,
  exp,
  float,
  floor,
  max,
  mix,
  normalWorld,
  normalWorldGeometry,
  normalize,
  positionWorld,
  select,
  smoothstep,
  uint,
  uniform,
  uvec3,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { packedUint } from '../../../shared/tsl/packed'
import { TownGlassNode } from '../../../shared/tsl/town-glass-node'
import { underEave } from '../../../shared/tsl/town-mirror'
import { TURN, paneTurn } from '../../../shared/tsl/town-panes'
import { aboveGround, bakedSun, besideWall, maps, softCap, windowLight, world } from '../../../shared/tsl/world'
import { nits } from './night-light'

const UV_M = 655.34
const yes = (c: N) => select(c, float(1), float(0))
const flat = (n: N): N => varying(n).setInterpolation('flat')

/** 밤에 불 켜진 방의 휘도(선형 장면 단위). 도시 외벽과 같은 밝기 */
const NIGHT_WINDOW = 0.0072

/** 굴절률 -> 수직 반사율 */
const f0 = (ior: N): N => ior.sub(1).div(ior.add(1)).pow(2)

/**
 * 커튼월의 밝기를 정하는 값(연출값). 해를 2배로 올린 뒤의 화면에서 사진의 유리 고층(하늘보다 어두운 짙은 파랑)에 맞췄다.
 * glass·spandrel·frame = 유리, 층 사이 판, 창틀의 바탕색에 곱하는 몫. 볕 든 면에서는 이 확산광이 비친 하늘보다 밝아 탑을 은회색으로 띄운다.
 * frameRough = 창틀의 거칠기. 크면 해의 반사광이 넓게 퍼져 면 전체가 희끄무레해진다.
 * mirror = 동마다 다른 수직 반사율의 범위, coat = 코팅 유리가 비추는 빛의 색(붉은빛을 덜 비춘다).
 */
const CURTAIN = { glass: 0.18, spandrel: 0.4, frame: 0.18, frameRough: 0.3, mirror: [0.28, 0.48], coat: [0.42, 0.74, 1] } as const

/** 밤마다 켜 두는 층(스카이라운지, 상가 앞면)의 빛: 전구색, 밝기와 판마다의 차이(켜진 방에 곱하는 몫), 한 칸의 판 수와 켜진 칸의 몫 */
const LOUNGE = { tone: [1, 0.72, 0.32], level: 0.45, spread: 0.35, bays: 3, lit: 0.7 } as const

/** 코팅하지 않은 집의 창: 수직 반사율과 비추는 빛의 색 */
const PLAIN = { mirror: 0.24, coat: [0.6, 0.84, 1] } as const

/** 커튼월에 더한 효과의 스위치(0이면 끔): 낮은 해를 금빛으로 되비추는 면, 모서리와 창틀을 따라 선 세로줄 */
export const towerSun = uniform(1)
export const towerLanes = uniform(1)
/** 밤의 창을 세대로 묶고 유리에 둘레 불빛을 옅게 비추는 것(0이면 방마다 따로 켜진다) */
export const towerHomes = uniform(1)
/** 한 세대의 방 수와 밤의 유리에 비친 둘레 불빛의 세기(선형 장면 단위) */
const HOME = { rooms: 3, veil: 0.00006 } as const

/**
 * 해를 되비추는 면의 퍼짐(기울기, 옆과 위아래)과 화면에서 누르기 시작하는 밝기(노출을 곱한 값).
 * 유리판은 저마다 0.5~1도씩 어긋나 달려, 낮은 해는 점 하나가 아니라 수십 m 높이의 금빛 면으로 비친다(aerial_12, 기준 사진 17:29).
 * 재질의 거울 반사광은 판의 거칠기(0.05)만큼만 퍼져 바늘 같은 점이 된다
 */
const SUN_SHEET = { across: 0.11, up: 0.13, knee: 0.48, patch: 0.7 } as const

/** 세로줄의 폭(창 칸 몇 개), 밝기가 갈리는 폭, 옆으로 비껴 비추는 각(rad) */
const LANE = { bays: 3, span: 0.5, turn: 0.1 } as const
/** 제니스의 창 칸의 너비와 층 높이(m). 이 탑만 은빛이 도는 회청색 유리라 칸의 크기로 알아본다(scripts/landmarks/marine.py) */
const SILVER_BAY = { wide: 1.8, tall: 3.6 } as const
const SILVER = { coat: [0.74, 0.88, 1], base: [0.072, 0.096, 0.116] } as const

/**
 * 고층의 유리 커튼월(build_landmarks.py의 curtain). 판마다 기울기와 유리색이 조금씩 달라 비친 하늘이 판마다 끊긴다.
 * 판이 화소보다 작아지면 평균값으로 넘어가 깜박이지 않는다.
 */
export const createCurtainMaterial = () => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'landmark-curtain'
  // 금빛 면, 세로줄, 세대로 묶은 창은 화소마다 난수와 그늘 그림을 더 읽는다. 1~3단계가 전보다 무거워지지 않게 0단계에서만 조립한다
  const rich = device.tier === 0
  const misc = flat(packedUint('misc', 16))
  const uvw = varying(attribute('uvw', 'vec4').mul(UV_M))
  const wall = varying(attribute('wall', 'vec4'))
  const acc = varying(attribute('acc', 'vec4'))
  const frame0 = wall.rgb.mul(wall.rgb)
  const tint = acc.rgb.mul(acc.rgb)
  const near01 = (v: N, at: number): N => smoothstep(0.01, 0.03, abs(float(v).div(1000).sub(at))).oneMinus()
  const silver = near01(misc.y, SILVER_BAY.wide).mul(near01(misc.z, SILVER_BAY.tall)).toVar('silverGlass')
  const refl = acc.a
  const pane = float(misc.w).div(65535)
  // 반사 세기의 자리가 가득 찬 면은 밤마다 켜 두는 층이다(scripts/landmarks/central_star.py의 LOUNGE). 세대의 난수를 따르지 않는다
  const lounge = smoothstep(0.93, 0.98, refl).toVar('loungeK')
  // 0에 가까우면 코팅하지 않은 집의 창이다. 방 안이 어두워 둘레의 푸른 판유리보다 짙게 보인다
  const plain = smoothstep(0.02, 0.06, refl).oneMinus().toVar('plainK')
  const cx = uvw.x.div(float(misc.y).div(1000).max(0.3)).add(1e-4)
  const cy = uvw.y.div(float(misc.z).div(1000).max(0.5)).add(1e-4)
  const hx = cx.mul(2)
  const col = floor(hx).toVar()
  const row = floor(cy).toVar()
  const cu = hx.sub(col)
  const cv = cy.sub(row)
  const wx = max(abs(dFdx(hx)), abs(dFdy(hx)))
  const wy = max(abs(dFdx(cy)), abs(dFdy(cy)))
  /** 0 = 판이 또렷이 보임, 1 = 화소보다 작음 */
  const far = smoothstep(0.35, 1.2, max(wx, wy)).toVar('curtainFar')
  // 판이 화소보다 작아지면 이웃 판을 묶은 덩어리(2, 4, 8장…)의 난수로 넘어간다. 평균만 남기면 고층이 매끈한 덩어리로 보인다
  const level = max(max(wx, wy).mul(2.5), 1).log2().toVar()
  const block = (l: N): N => {
    const s = l.exp2()
    return hash3(uvec3(uint(floor(hx.div(s)).add(8192)), uint(floor(cy.div(s.div(4).max(1))).add(4096)), misc.x.add(uint(l).mul(uint(131)))))
  }
  const lo = floor(level)
  const b0 = block(lo).toVar()
  const b1 = block(lo.add(1)).toVar()
  const between = level.sub(lo).toVar()
  const patch = mix(b0, b1, between).sub(0.5).mul(far).toVar('panePatch')
  const h = hash3(uvec3(uint(col.add(8192)), uint(row.add(4096)), misc.x)).toVar('pane')
  const h2 = hash3(uvec3(uint(col.add(8192)), uint(row.add(4096)), misc.x.add(uint(77)))).toVar()
  const P = positionWorld
  const n = maps.noise.sample(uvw.xy.mul(0.05 / 4)).x
  // 세로줄: 창 칸 몇 개마다 비치는 쪽과 밝기가 다르다. 사진의 유리 고층은 가까이에서도 멀리서도 세로로 갈려 보인다
  const stripe = hx.div(LANE.bays * 2)
  const laneHash = (at: N): N => hash3(uvec3(uint(at.add(4096)), misc.x, uint(61)))
  const laneFade = smoothstep(0.35, 1.4, max(abs(dFdx(stripe)), abs(dFdy(stripe)))).oneMinus()
  const lane: N = !rich ? vec3(0) : laneHash(floor(stripe)).sub(0.5).mul(laneFade).mul(towerLanes).toVar('towerLane')
  // 이음(멀리언, 층 띠)의 경계는 화소 폭만큼 부드럽게 한다
  const edge = (d: N, at: number, w: N) => smoothstep(float(at).sub(w.mul(0.6)), float(at).add(w.mul(0.6)).add(1e-4), d)
  const mull = mix(edge(abs(cu.sub(0.5)), 0.465, wx), float(0.07), far)
  const span = mix(edge(cv, 0.22, wy).oneMinus(), float(0.22), far)
  const gl = mull.oneMinus().mul(span.mul(0.75).oneMinus()).toVar('glassK')
  // 유리의 밝기는 바탕색이 아니라 비침에서 나온다. 바탕을 짙게 두어야 어두운 쪽을 비추는 면이 짙은 남색으로 내려간다
  let glass: N = tint
    .mul(CURTAIN.glass)
    .mul(mix(h.x.mul(0.5).add(0.75), float(1), far))
    .mul(n.mul(0.2).add(0.9))
  const blind = yes(h.y.lessThan(0.035))
    .mul(yes(cv.greaterThan(0.5)))
    .mul(far.oneMinus())
  glass = glass.add(
    vec3(...SILVER.base)
      .mul(silver)
      .mul(lane.x.mul(1.3).add(1)),
  )
  glass = mix(glass, vec3(0.26, 0.25, 0.24), blind.mul(0.4))
  const frame = frame0.mul(n.mul(0.5).add(0.75))
  let base: N = mix(frame.mul(CURTAIN.frame), glass, gl)
  base = mix(base, tint.mul(CURTAIN.spandrel).add(frame0.mul(0.02)), span.mul(mull.oneMinus()))
  // 내민 층의 밑은 하늘빛이 거의 들지 않는다. 도시의 하늘 가림은 4m 칸이라 이것을 모른다
  base = base.mul(underEave(P, normalWorldGeometry).mul(0.8).oneMinus()).toVar('curtainBase')
  m.colorNode = base
  // 멀어져도 유리의 거칠기를 올리지 않는다. 올리면 먼 고층의 비침이 사라진다
  const sleek = h2.x.mul(0.03).add(0.045)
  m.roughnessNode = mix(float(CURTAIN.frameRough), sleek, gl)
  // 코팅 유리는 붉은빛을 덜 비춰 하늘보다 푸르고 어둡게 보인다. 반사율은 동마다 다르다(0.15~0.35)
  const tower = hash3(uvec3(misc.x, uint(5), uint(23))).toVar()
  const coated = mix(max(f0(refl.mul(1.6).add(1.45)), mix(float(CURTAIN.mirror[0]), float(CURTAIN.mirror[1]), tower.z)), float(PLAIN.mirror), plain)
  // 해가 진 뒤의 붉은 서쪽 하늘을 은빛 그대로 비추면 탑이 벽돌색이 된다
  m.specularColorNode = mix(
    vec3(1),
    mix(mix(vec3(...CURTAIN.coat), vec3(...PLAIN.coat), plain), vec3(...SILVER.coat), silver.mul(smoothstep(0, 0.5, world.night).oneMinus())),
    gl,
  ).mul(mix(f0(float(1.5)), coated, gl).div(0.04))
  // 판의 기울기: 대부분 작고 몇 장만 크다. 3m 폭의 완만한 휨을 더한다
  const w0 = maps.noise.sample(uvw.xy.mul(0.33 / 8)).toVar()
  const warp = vec3(w0.x, w0.y, w0.z).sub(0.5).mul(0.03)
  const tilt = h.sub(0.5).mul(pane.mul(pane).mul(0.04).add(0.014)).add(warp).mul(gl).mul(far.oneMinus())
  // 판이 보이지 않을 만큼 멀어도 넓은 휨은 남긴다. 다 지우면 고층이 매끈한 금속판처럼 보인다
  // 휨은 건물 높이 방향으로 길다. 판 묶음마다 꺾으면 네모 얼룩이 지므로 묶음의 몫은 조금만 남긴다
  const w1 = maps.noise.sample(uvw.xy.mul(vec2(0.06, 0.007)).add(0.37)).toVar()
  const bend = vec3(w1.x, w1.y, w1.z).sub(0.5).mul(0.03).mul(gl)
  // 면마다 조금씩 다른 쪽을 비춘다. 옆면과 앞면, 이웃한 동의 비침이 갈린다
  const face = hash3(uvec3(misc.x, uint(floor(normalWorldGeometry.x.mul(3).add(8))), uint(floor(normalWorldGeometry.z.mul(3).add(8)))))
    .sub(0.5)
    .mul(vec3(TURN.wall, TURN.wall * 0.6, TURN.wall))
    .mul(gl)
    .mul(paneTurn)
  const sideways = normalize(vec3(normalWorldGeometry.z.negate(), 0, normalWorldGeometry.x).add(vec3(1e-5, 0, 0)))
  const nw = normalize(
    normalWorld
      .add(tilt)
      .add(bend)
      .add(patch.mul(0.012).mul(gl))
      .add(face)
      .add(sideways.mul(lane.y.mul(LANE.turn)).mul(gl)),
  ).toVar('curtainNormal')
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(nw, 0)).xyz)
  // 유리에는 하늘과 둘레의 산·건물, 내려다본 바다와 땅이 비친다. 구역 둘레는 정밀한 높이 그림을, 그 밖은 도시 전체 높이 지도를 걷는다
  m.envNode = new TownGlassNode(gl, { normal: nw, roughness: sleek }) as never
  m.specularIntensityNode = patch.y.mul(0.14).add(0.86).mul(lane.x.mul(LANE.span).add(1))
  // 켜진 창: 원본은 17:30에 4.5%
  const on = (x: N): N => yes(x.greaterThan(0.955))
  // 멀리서도 창 몇 칸씩 뭉쳐 켜진 것처럼 보이게 한다. 비율만 남기면 건물 전체가 고르게 빛난다
  const pane01 = gl.mul(span.oneMinus()).toVar()
  const day = mix(on(h.z), mix(on(b0.z.add(0.1)), on(b1.z.add(0.1)), between).mul(0.36), far).mul(pane01)
  const warm = mix(vec3(1, 0.7, 0.42), vec3(1, 0.93, 0.8), h2.y)
  // 밤에는 판 넷(3m쯤)이 방 하나다. 주거동이 대부분이고 몇 동은 층마다 흰 띠로 켜지는 사무실이다. 동마다 켜진 비율이 다르다.
  // 방을 저마다 따로 켜면 크기가 같은 흰 네모가 온 면에 고르게 흩어져 QR 코드처럼 보인다. 방 셋이 한 세대라 함께 켜지고, 층과 줄마다 켜진 몫이 다르다
  const room = vec2(hx.div(4), cy)
  const home = hash3(uvec3(uint(floor(room.x.div(HOME.rooms)).add(4096)), uint(row.add(4096)), misc.x.add(uint(389)))).toVar('home')
  const stack = hash3(uvec3(uint(floor(room.x.div(HOME.rooms)).add(4096)), uint(floor(cy.div(6)).add(64)), misc.x.add(uint(811)))).toVar()
  const office = yes(tower.y.lessThan(0.12))
  const near: N = smoothstep(0.5, 2, max(wx.div(4 * HOME.rooms), wy))
    .oneMinus()
    .mul(towerHomes)
    .mul(office.oneMinus())
    .toVar('homesNear')
  const share0 = tower.x.mul(0.18).add(0.17)
  const share = share0.mul(mix(float(1), yes(home.x.lessThan(0.42)).mul(1.75).add(0.1).mul(stack.x.mul(0.9).add(0.55)), near))
  const rooms = windowLight(room, max(wx.div(4), wy), misc.x, rich ? share : share0, office)
  // 푸른 유리 위에서는 어둑한 전구색 창이 갈색 얼룩으로 보이므로 주백색 쪽으로 모은다. 다만 세대마다 전구색과 흰빛이 갈리고 밝기도 넓게 흩어진다
  const tone = mix(vec3(1, 0.86, 0.66), mix(vec3(1, 0.68, 0.36), vec3(1, 0.93, 0.82), smoothstep(0.35, 0.75, home.y)), near)
  const level01 = mix(float(1), home.z.mul(home.z).mul(1.15).add(0.3), near)
  const loungeOn = yes(hash3(uvec3(uint(floor(hx.div(LOUNGE.bays)).add(4096)), uint(row.add(4096)), misc.x.add(uint(977)))).x.lessThan(LOUNGE.lit))
  const windows = mix(rooms, (rich ? tone : vec3(1, 0.86, 0.66)).mul(rooms.dot(vec3(0.45, 0.4, 0.15))), 0.65)
    .mul(rich ? level01 : 1)
    .mul(mix(float(1.5), float(1), smoothstep(0.75, 1, world.night)))
    .mul(lounge.oneMinus())
    .add(
      vec3(...LOUNGE.tone)
        .mul(h2.y.mul(LOUNGE.spread).add(LOUNGE.level))
        .mul(loungeOn)
        .mul(lounge),
    )
  // 유리에는 둘레 거리의 불빛과 밤하늘이 옅게 비친다. 없으면 벽이 새까만 판이 되고 창만 떠 보인다
  const veil: N = !rich
    ? vec3(0)
    : mix(vec3(1, 0.78, 0.55), vec3(0.5, 0.64, 1), smoothstep(0, 110, aboveGround(P)))
        .mul(exp(aboveGround(P).div(-260)))
        .mul(lane.x.mul(1.1).add(1))
        .mul(HOME.veil)
        .mul(towerHomes)
  // 천장등이 있는 위쪽이 밝고, 블라인드를 내린 방은 어둡다
  const blinds = mix(
    h.y
      .mul(0.5)
      .add(0.6)
      .mul(smoothstep(0.35, 0.95, cv).mul(0.7).add(0.65)),
    float(0.85),
    far,
  )
  const sheet: N = !rich
    ? vec3(0)
    : sunSheet(
        nw,
        gl.mul(
          mix(h.x, b0.x, far)
            .mul(SUN_SHEET.patch * 2)
            .add(1 - SUN_SHEET.patch),
        ),
        coated,
      )
  m.userData.switches = { towerSun, towerLanes, towerHomes }
  applyCityLight(
    m,
    base,
    sheet.add(mix(warm.mul(day).mul(h2.z.mul(0.7).add(0.45)).mul(nits(170)), windows.mul(pane01).mul(blinds).mul(NIGHT_WINDOW).add(veil), world.night)),
  )
  return m
}

/** 낮은 해를 되비추는 유리 면의 빛(발광으로 더한다). n = 판의 바른 방향, amount = 유리의 몫 x 판마다 다른 밝기, f = 수직 반사율 */
const sunSheet = (n: N, amount: N, f: N): N =>
  Fn(() => {
    const out = vec3(0).toVar()
    const normal = vec3(n).toVar()
    const sun = vec3(world.sunDir).toVar()
    const view = cameraPosition.sub(positionWorld).normalize().toVar()
    const half = view.add(sun).normalize().toVar()
    const off = half.sub(normal.mul(half.dot(normal))).toVar()
    const lobe = exp(
      off.xz
        .dot(off.xz)
        .div(2 * SUN_SHEET.across ** 2)
        .add(off.y.mul(off.y).div(2 * SUN_SHEET.up ** 2))
        .negate(),
    )
      .mul(amount)
      .mul(towerSun)
      .mul(world.sunUp)
      .mul(world.night.oneMinus())
      // 해가 높으면 곧게 선 벽은 해를 발밑으로 되비춘다. 그때의 밝은 점은 재질의 거울 반사광이 그린다
      .mul(smoothstep(0.28, 0.5, sun.y).oneMinus())
      .toVar()
    const at = vec3(besideWall).toVar()
    If(lobe.greaterThan(0.002).and(normal.dot(sun).greaterThan(0.01)), () => {
      const beam = vec3(world.hazeSun)
        .mul(4 * Math.PI)
        .div(vec3(0.66, 0.84, 1))
      const schlick = f.add(f.oneMinus().mul(view.dot(half).oneMinus().max(0).pow(5)))
      // 미세면의 분포: 기울기의 정규분포를 그 넓이로 나누고, 반사가 겹쳐 세는 4를 나눈다
      const spread = 1 / (4 * 2 * Math.PI * SUN_SHEET.across * SUN_SHEET.up)
      // 화면의 흰색을 넘는 빛은 색 보정에서 흰빛으로 빠진다. 낮은 해의 금빛이 남도록 색을 짙게 하고 밝기를 눌러 둔다
      const gold = beam.div(beam.r.max(1e-5)).pow(1.7).mul(beam.r)
      out.assign(softCap(gold.mul(schlick).mul(lobe).mul(spread).mul(bakedSun(at)), SUN_SHEET.knee))
    })
    return out
  })()

/** 난간, 차양, 등롱의 얇은 유리판. 원본처럼 투과 대신 반투명 혼합을 쓰되, 안쪽 형상이 없는 창은 하늘이 그대로 비치지 않게 더 불투명하다(내보낼 때 정함). */
export const createGlassMaterial = () => {
  const m = new MeshPhysicalNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide })
  m.name = 'landmark-glass'
  const col = varying(attribute('col', 'vec4'))
  const c = col.rgb.mul(col.rgb)
  m.colorNode = vec4(c, 1)
  m.opacityNode = flat(attribute('prm', 'vec4').y)
  m.roughnessNode = float(0.05)
  m.specularColorNode = vec3(f0(float(1.9)).div(0.04))
  // 얇은 유리에도 둘레의 산과 건물이 비친다
  m.envNode = new TownGlassNode(float(1), { normal: normalWorld, roughness: float(0.05) }) as never
  applyCityLight(m, c)
  return m
}

/** 갯바위 둘레의 흰 거품. position.w가 0(바위)에서 1(바다)로 갈수록 성기고, 물결에 맞춰 밀려왔다 빠진다. */
export const createFoamMaterial = (clock: N) => {
  const m = new MeshPhysicalNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  m.name = 'landmark-foam'
  const t = varying(attribute('position', 'vec4').w)
  const P = positionWorld.xz
  const drift = clock.mul(0.05)
  const n = maps.noise
    .sample(P.mul(1.3 / 8).add(drift.mul(0.3)))
    .z.mul(0.65)
    .add(maps.noise.sample(P.mul(5.5 / 32).sub(drift.mul(0.2))).w.mul(0.35))
  const swell = clock.mul(0.55).add(P.x.add(P.y).mul(0.02)).sin().mul(0.05)
  const c = vec3(0.82, 0.85, 0.86)
  m.colorNode = vec4(c, 1)
  m.opacityNode = stepBl(n.sub(t.mul(0.42)).add(swell), 0.3, 0.42).mul(0.92)
  m.roughnessNode = float(0.7)
  applyCityLight(m, c)
  return m
}
