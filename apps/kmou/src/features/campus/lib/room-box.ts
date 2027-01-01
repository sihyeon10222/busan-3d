import { MeshStandardNodeMaterial } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { hash3 } from '../../../shared/tsl/math'
import {
  attribute,
  cameraPosition,
  dot,
  float,
  floor,
  fract,
  fwidth,
  max,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  select,
  sin,
  smoothstep,
  step,
  uint,
  uvec3,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { bakedSun, besideWall, world } from '../../../shared/tsl/world'
import { paneCoords, paneDust, paneReflection } from './glass'
import { LAMP, litLate, type RoomLight } from './materials'
import type { SceneMirror } from './reflection'

/** 방을 짓는 건물을 멀리서 볼 때의 구운 평균(하늘빛, 실내등). 층마다의 값은 가까이 가야 안다. 177개 층의 가운데 값이다 */
const USUAL = vec2(0.047, 0.092)
/** 하늘빛 평균에 곱하는 세기. 받은 층과 나란히 놓고 맞춘 값이다(interiors.ts의 SKY) */
const SKY = 1.6

const flat = (n: N): N => varying(n).setInterpolation('flat')
const box = (v: N, lo: N, hi: N, soft: N): N =>
  smoothstep(float(lo).sub(soft), float(lo).add(soft), v).mul(smoothstep(float(hi).add(soft), float(hi).sub(soft), v))

/** 창의 갈래(정점의 mat.x). scripts/kit/panes.py와 같은 값이다. roll부터는 네 칸으로 센 만큼 내려온 롤 블라인드 */
export const PANE = { plain: 0, home: 1, bare: 9, roll: 10 } as const

/**
 * 창 너머의 방 한 칸. 실제 형상 없이 시선이 네모난 방의 어느 벽, 바닥, 천장에 닿는지 셈해 칠한다(인테리어 매핑).
 * 걸으면 방 안이 창틀 뒤에서 어긋나 움직여, 어두운 판을 댄 창과 달리 속이 있는 건물로 보인다.
 * 창문마다 블라인드와 커튼이 저마다의 높이로 내려와 있다. 창틀 무리마다 같은 씨앗(seed)을 주면 같은 방이 된다.
 */
const roomBox = (o: { at: N; size: N; d: N; seed: N; home: N; daylight: N; lamp: N; panel: N; outside: N; far: N; fixed: N }): N => {
  const { size, d } = o
  const h = hash3(uvec3(uint(o.seed.mul(255).add(0.5)), uint(17), uint(5))).toVar()
  const own = hash3(uvec3(uint(o.seed.mul(255).add(0.5)), uint(size.x.mul(50)), uint(size.y.mul(50)).add(uint(91)))).toVar()
  const p = o.at.mul(size).toVar()
  // 방의 크기: 옆벽은 창에서 0.5~2.4m 밖, 바닥은 창턱 밑, 깊이 4~7m
  const x0 = h.x.mul(1.9).add(0.5).negate()
  const x1 = size.x.add(h.y.mul(1.9).add(0.5))
  const sill = select(size.y.greaterThan(2.3), float(0.25), float(0.95))
  const z0 = sill.negate()
  const z1 = size.y.add(0.5)
  const deep = h.z.mul(3).add(4)
  const inward = d.z.max(0.02)
  const tx = select(d.x.greaterThan(0), x1, x0)
    .sub(p.x)
    .div(select(d.x.abs().lessThan(1e-3), float(1e-3), d.x))
  const tz = select(d.y.greaterThan(0), z1, z0)
    .sub(p.y)
    .div(select(d.y.abs().lessThan(1e-3), float(1e-3), d.y))
  const ty = deep.div(inward)
  const t = tx.min(tz).min(ty).toVar()
  const hit = vec3(p, 0).add(d.mul(t)).toVar()
  const back = step(ty, t.add(1e-4))
  const flatZ = step(tz, t.add(1e-4)).mul(back.oneMinus())
  const up = step(0, d.y)
  const soft = fwidth(hit).length().clamp(0.004, 0.3).toVar()
  const wall = mix(vec3(0.62, 0.61, 0.57), vec3(0.5, 0.56, 0.6), own.z.mul(own.z)).toVar()
  // 안쪽 벽: 문과 그 옆의 어두운 것(책장, 옷장)
  const doorX = h.y.mul(size.x)
  const door = box(hit.x, doorX, doorX.add(0.95), soft).mul(smoothstep(z0.add(2.1).add(soft), z0.add(2.1).sub(soft), hit.y))
  const shelfX = doorX.add(1.4)
  const shelf = box(hit.x, shelfX, shelfX.add(1.6), soft).mul(smoothstep(z0.add(1.85).add(soft), z0.add(1.85).sub(soft), hit.y))
  let c: N = mix(wall, vec3(0.24, 0.15, 0.09), door.mul(back))
  c = mix(c, vec3(0.16, 0.13, 0.11), shelf.mul(back).mul(step(0.35, h.x)))
  const floors = mix(vec3(0.27, 0.25, 0.22), vec3(0.24, 0.15, 0.08), o.home)
  c = mix(c, mix(floors, vec3(0.74, 0.74, 0.72), up), flatZ)
  // 천장의 평판등
  const g = vec2(fract(hit.x.add(h.x.mul(2)).div(2.4)), fract(hit.z.div(2.2)))
  const led = box(g.x, 0.36, 0.61, soft.div(2.4))
    .mul(box(g.y, 0.36, 0.63, soft.div(2.2)))
    .mul(flatZ)
    .mul(up)
    .mul(smoothstep(0.3, 0.12, soft))
  // 창가와 방 가운데의 가구: 두 겹의 판에 책상, 모니터, 의자의 높이만 그린다
  let depth: N = hit.z
  for (const [k, z] of [
    [1, 2.7],
    [2, 0.8],
  ]) {
    const s = float(z).div(inward)
    const q = p.add(d.xy.mul(s)).toVar()
    const cell = floor(q.x.sub(x0).div(0.62))
    const r = fract(
      sin(
        cell
          .mul(12.9898)
          .add(o.seed.mul(311))
          .add(k * 7.7),
      ).mul(43758.5453),
    )
    const top = z0.add(0.74).add(select(r.greaterThan(0.45), r.sub(0.45).mul(1.05), float(0)))
    const s2 = soft.mul(0.7)
    const on = smoothstep(top.add(s2), top.sub(s2), q.y)
      .mul(step(s, t))
      .mul(box(q.x, x0, x1, s2))
    c = mix(c, mix(vec3(0.05, 0.05, 0.055), vec3(0.3, 0.2, 0.12), step(q.y, z0.add(0.74)).mul(0.6)).mul(r.mul(0.7).add(0.6)), on)
    depth = mix(depth, float(z), on)
  }
  // 낮빛은 창에서 멀어질수록 옅다
  const fall = depth.div(-2.4).exp().mul(1.7).add(0.35)
  let out: N = c.mul(o.daylight.mul(fall).add(o.lamp)).add(vec3(1, 0.97, 0.92).mul(o.panel).mul(led))
  // 창 안쪽에 드리운 것. 0 = 없음, 롤 블라인드, 세로 커튼. 가까이에서만 결이 보인다
  const kind = own.x
  const fine = smoothstep(45, 12, o.far)
  const y = o.at.y.oneMinus()
  // 실제 방이 있는 창은 그 방의 블라인드를 그대로 따른다(fixed = 내려온 칸 수, 없으면 음수). 방을 받을 때 높이가 튀지 않는다
  const real = o.fixed.greaterThan(-0.5)
  const loose = mix(own.y.mul(own.y).mul(0.95).add(0.06), select(own.y.greaterThan(0.8), float(1), own.y.mul(0.6)), 0.5)
  const drop = select(real, o.fixed.div(4), loose)
  const edge = float(0.012).div(size.y).add(fwidth(o.at.y))
  const roll = smoothstep(drop.add(edge), drop.sub(edge), y).mul(box(o.at.x, 0.01, 0.99, float(0.01)))
  const bar = smoothstep(edge, 0, y.sub(drop).add(0.012).abs())
  const open = own.y.mul(0.36).add(0.06)
  const drawn = max(smoothstep(open.add(0.01), open, o.at.x), smoothstep(open.mul(own.z).add(0.01), open.mul(own.z), o.at.x.oneMinus()))
  const isRoll = select(real, step(0.5, o.fixed), step(0.3, kind).mul(step(kind, mix(float(0.86), float(0.5), o.home))))
  const isCurtain = select(real, float(0), step(mix(float(0.86), float(0.5), o.home), kind))
  const fold = sin(
    o.at.x
      .mul(size.x)
      .mul(38)
      .add(sin(o.at.y.mul(3)).mul(0.6)),
  )
    .mul(0.16)
    .mul(fine)
    .add(0.9)
  const slat = fract(o.at.y.mul(size.y).div(0.026)).sub(0.5).abs().mul(0.3).add(0.85)
  const cloth = select(
    real,
    vec3(0.72, 0.7, 0.64),
    mix(mix(vec3(0.66, 0.64, 0.57), vec3(0.42, 0.45, 0.48), step(0.6, own.z)), mix(vec3(0.7, 0.66, 0.58), vec3(0.4, 0.34, 0.3), step(0.55, own.z)), o.home),
  )
  const cover = roll.mul(isRoll).max(drawn.mul(isCurtain))
  const weave = mix(mix(float(1), slat, fine.mul(step(0.75, own.z)).mul(select(real, float(0), float(1)))), fold, isCurtain).mul(
    bar.mul(isRoll).mul(0.45).oneMinus(),
  )
  out = mix(out, cloth.mul(weave).mul(o.outside.add(o.lamp.mul(0.45))), cover)
  // 유리에 붙인 종이 한두 장
  const note = box(p.x, own.z.mul(size.x.mul(0.7)).add(0.12), own.z.mul(size.x.mul(0.7)).add(0.33), float(0.006)).mul(box(p.y, 0.3, 0.6, float(0.006)))
  out = mix(
    out,
    vec3(0.7, 0.69, 0.64).mul(o.outside.add(o.lamp.mul(0.3))),
    note
      .mul(step(0.9, own.x.mul(7.3).fract()))
      .mul(select(real, float(0), float(1)))
      .mul(o.home.oneMinus())
      .mul(fine),
  )
  return out
}

/** 밤에 켜진 창 하나의 색과 밝기(materials.ts의 nightWindow) */
type NightWindow = (key: N) => N

/**
 * 창. glazed면 유리까지 한 장으로 그리고(방을 짓지 않은 건물, 멀리서 보는 판), 아니면 앞에 유리가 따로 있다(방을 받지 않은 층).
 * 빛 계산을 모두 스스로 하므로 조명은 끈다. 거칠기를 1로 적어 두어야 화면 반사가 이 화소에서 헛되이 광선을 쏘지 않는다.
 */
export const createWindowMaterial = (ctx: CampusContext, mirror: SceneMirror, room: RoomLight, nightWindow: NightWindow, glazed: boolean) => {
  const m = new MeshStandardNodeMaterial()
  m.name = glazed ? 'campus-window' : 'campus-window-room'
  m.lights = false
  m.fog = false
  m.roughnessNode = float(1)
  m.metalnessNode = float(0)
  const col = varying(attribute('col', 'vec4'))
  const key = flat(attribute('col', 'vec4').a).toVar()
  const mat = flat(attribute('mat', 'uvec4'))
  const tint = col.rgb.mul(col.rgb)
  const { at, size } = paneCoords()
  const n = normalWorldGeometry.normalize()
  const along = normalize(vec3(n.z.negate(), 0, n.x))
  const view = normalize(positionWorld.sub(cameraPosition)).toVar()
  const far = positionWorld.sub(cameraPosition).length()
  const d = vec3(view.dot(along), view.y, view.dot(n).negate())
  const home = mat.x.equal(uint(PANE.home)).toFloat()
  const seed = float(mat.y).div(255)
  const sky = (ctx.skyRadiance(n, float(1)) as N).rgb
  const outside = sky.mul(0.75).add(vec3(world.sunLight).mul(n.dot(world.sunDir).max(0)).mul(bakedSun(besideWall)).div(Math.PI).mul(0.55))
  const tone = hash3(uvec3(mat.y, uint(3), uint(11))).toVar()
  /** 방을 받지 않은 창 너머의 빛. 먼 판과 가까운 판이 같은 식을 써야 다가갈 때 켜진 방이 바뀌지 않는다 */
  const unfetched = (mean: N) => {
    // 창이 화소보다 작아지면 어두운 벽과 섞여 건물이 꺼진 듯 보인다(nightWindow와 같은 까닭)
    const late = litLate(float(mat.y), room.peek)
      .mul(smoothstep(90, 700, far).mul(room.peek).mul(1.3).add(1))
      .toVar()
    return {
      daylight: vec3(0.75, 0.82, 0.9).mul(mean.x.mul(SKY)).mul(world.daylight).mul(0.9),
      // 방마다의 밝기는 materials.ts의 roomLamp와 같은 폭이다
      lamp: vec3(1, 0.94, 0.86).mul(mean.y.mul(LAMP)).mul(room.level).mul(seed.mul(0.55).add(0.55)).mul(late),
      panel: room.level.mul(0.2).mul(late),
    }
  }
  /** 실제 방이 있는 창(panes.py가 방의 씨앗을 준 것) */
  const real = float(mat.x).greaterThanEqual(PANE.bare)
  let daylight: N
  let lamp: N
  let panel: N
  if (glazed) {
    const night = nightWindow(key)
    // 낮에도 열에 셋은 불을 켜 둔다
    const day = tone.x.lessThan(0.3).toFloat().mul(world.night.oneMinus()).mul(home.oneMinus())
    const own = unfetched(USUAL)
    daylight = select(real, own.daylight, sky.mul(0.11))
    lamp = select(real, own.lamp, night.mul(1.7).add(vec3(1, 0.96, 0.9).mul(day.mul(0.0085))))
    panel = select(real, own.panel, night.mul(7).dot(vec3(0.3333)).add(day.mul(0.16)))
  } else {
    // 층의 구운 평균(제곱근으로 실려 온다)
    const lit = vec2(mat.zw).div(255)
    ;({ daylight, lamp, panel } = unfetched(lit.mul(lit)))
  }
  // 방을 짓는 건물의 창은 모두 실제 값을 따른다. 블라인드가 없는 방(bare)은 0칸이다
  const fixed = select(real, float(mat.x).sub(PANE.roll).max(0), float(-1))
  const inside = roomBox({ at, size, d, seed, home, daylight, lamp, panel, outside, far, fixed })
  if (!glazed) {
    m.colorNode = inside
    return m
  }
  const p = paneReflection(ctx, mirror, key)
  const dust = paneDust(at, size, far)
  const cast = mix(vec3(1), tint.div(dot(tint, vec3(0.3333)).max(0.05)), 0.25)
  const dim = dot(tint, vec3(0.3333)).mul(0.5).add(0.5)
  m.colorNode = inside
    .mul(mix(vec3(1), cast, 0.6))
    .mul(p.fresnel.oneMinus())
    .mul(dim)
    .mul(dust.oneMinus())
    .add(p.light.mul(cast).mul(p.fresnel))
    .add(sky.mul(dust).mul(0.45))
  return m
}
