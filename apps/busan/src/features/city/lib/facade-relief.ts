import * as TSL from 'three/tsl'
import { hash3, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  cameraPosition,
  dot,
  float,
  floor,
  max,
  min,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  select,
  smoothstep,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'

const { Loop } = TSL as unknown as Record<string, N>

/** 창의 깊이(시차와 해 방향의 자기 그늘)를 끄는 스위치. 0이면 창이 벽과 한 면이다 */
export const windowDepth = uniform(1)
/** 창의 깊이를 계산하기 시작하는 창의 크기에 곱하는 수. 2면 화면에서 두 배 큰 창부터, 곧 절반 거리까지만 계산한다(기기 단계) */
export const depthReach = uniform(1)
/** 유리 뒤의 방을 끄는 스위치. 0이면 유리 안쪽이 고른 색이다 */
export const windowRooms = uniform(1)
/** 살림집 창의 속커튼과 겹유리의 반사를 끄는 스위치. 0이면 2차의 어두운 창이다 */
export const windowSheer = uniform(1)

/** 창 칸이 화소 몇 개보다 커야 깊이를 계산하는지(칸 / 화소). 이보다 멀면 깊이가 한 화소도 되지 않는다 */
const REACH = { from: 0.09, full: 0.03 } as const
/** 시선이 벽에 누울 때 깊이의 몇 배까지 옆으로 미는지. 이 값의 역수가 시선의 벽 쪽 성분의 하한이다 */
const GRAZE = 0.12
/**
 * 벽을 따라 걸으며 비스듬히 볼 때 깊이를 접는 각(시선의 벽 쪽 성분)과, 깊이 25cm의 창에서 옆으로 미는 양의 상한(칸의 몫).
 * 눕는 시선일수록 미는 양이 끝없이 커져 문틀이 여러 겹으로 어긋나고 살이 조각난다
 */
export const LEAN = { flat: 0.12, full: 0.34, most: 0.3 } as const
/** 비스듬한 정도가 남기는 깊이의 몫. 셰이더와 같은 식의 숫자판 */
export const leanShare = (facing: number) => {
  const t = Math.min(1, Math.max(0, (facing - LEAN.flat) / (LEAN.full - LEAN.flat)))
  return t * t * (3 - 2 * t)
}
/** 벽에서 2m 떨어져 볼 때 칸의 절반이 시선을 기울이는 양(칸의 몫). 이보다 바싹 붙으면 칸의 먼 모서리를 기준으로 미는 양을 줄인다 */
const BESIDE = 0.25
/**
 * 창 한 칸이 함께 쓰는 몫: lean = 남기는 깊이, hold = 시선을 미는 양에 곱하는 수. away = 칸 가운데에서 눈까지(벽의 틀, m).
 * 화소마다 셈하면 벽에 바싹 붙었을 때 한 칸 안에서도 미는 양이 달라져 곧은 창틀이 물결처럼 휜다. 칸마다 한 값이면 직선은 직선으로 남는다.
 * 셰이더(cellHold)와 같은 식의 숫자판
 */
export const cellShare = (away: [number, number, number], bay: number, storey: number) => {
  const z = Math.max(away[2], 1e-3)
  const edge = Math.max(0.5 / z - BESIDE, 0)
  const reach = Math.hypot(Math.abs(away[0]) / z / bay + edge, Math.abs(away[1]) / z / storey + edge)
  return { lean: leanShare(away[2] / Math.hypot(...away)), hold: Math.min(1, LEAN.most / 0.25 / reach) }
}
const cellHold = (away: N, bay: N, storey: N) => {
  const z = away.z.max(1e-3).toVar()
  const edge = float(0.5).div(z).sub(BESIDE).max(0)
  const reach = away.xy.abs().div(z).div(vec2(bay, storey)).add(edge).length()
  return { lean: smoothstep(LEAN.flat, LEAN.full, away.z.div(away.length())), hold: float(LEAN.most / 0.25).div(reach.max(LEAN.most / 0.25)) }
}
/**
 * 구멍 안인데 들어간 깊이가 이 몫보다 얕은 자리는 방범창의 살이다(틀은 유리의 0.65배 넘게 들어가 있다). 옆면으로 치지 않고 살 사이로 유리를 본다.
 * 옆면으로 치면 살마다 흰 문설주 조각이 생긴다
 */
const BAR = 0.62

/**
 * 벽의 틀에서 본 시선과 해. x = 벽을 따라(u가 느는 쪽), y = 위, z = 벽 바깥.
 * 벽은 수직이라 접선을 법선에서 바로 얻는다(생성기의 u는 법선의 오른쪽으로 는다: tile_buildings.py facades()).
 */
export const wallFrame = () => {
  const out: N = normalWorldGeometry
  const along = normalize(vec3(out.z, 0, out.x.negate()))
  const toEye = normalize(cameraPosition.sub(positionWorld))
  const eye = vec3(dot(toEye, along), toEye.y, dot(toEye, out).max(GRAZE)).toVar('eyeOnWall')
  const sun = vec3(dot(world.sunDir, along), world.sunDir.y, dot(world.sunDir, out)).toVar('sunOnWall')
  /** 눈까지(m). eye와 달리 길이를 맞추지 않고 하한도 두지 않는다 */
  const span = cameraPosition.sub(positionWorld)
  const away = vec3(dot(span, along), span.y, dot(span, out)).toVar('awayFromWall')
  return { along, eye, away, sun }
}

interface Recess {
  /** 벽 면에서의 칸 안 자리(0~1) */
  f: N
  bay: N
  storey: N
  /** 칸 / 화소 */
  footprint: N
  /** 이 화소에서 눈까지(벽의 틀, m) */
  away: N
  sun: N
  /** 칸 안의 자리(벗어나면 되풀이) -> 벽 면에서 들어간 깊이(m, 0 이상)와 내민 높이(m, 0 이상) */
  depthAt: (c: N) => N
  riseAt: (c: N) => N
  /** x = 들어간 깊이, y = 창이나 문의 구멍 안이면 0보다 크다(살이 덮은 자리도) */
  sunkAt: (c: N) => N
  /** 구멍의 옆면과 자기 그늘을 곱게 살핀다. 그림을 여섯 번쯤 더 읽는다(가까운 창에서만) */
  fine: boolean
}

/**
 * 높이 채널을 따라 시선을 걸어 창을 들어가 보이게 한다.
 * 창의 깊이는 한두 단(틀, 유리)뿐이라 촘촘히 걷지 않고, 들어간 깊이만큼 민 자리를 두 번 고쳐 찾고, 구멍의 옆면에 걸리면 그 사이만 이분한다.
 * 돌려주는 값: xy = 닿은 자리(칸 안), z = 닿은 깊이(m), w = 옆면(0 없음, 1 문설주, 2 인방·창턱) + 해가 드는 정도 x 0.5 (+ 4 = 살 사이로 본 유리)
 */
export const recess = (r: Recess): N =>
  Fn(() => {
    const out = vec4(r.f, 0, 0.5).toVar()
    const cell = cellHold(r.away.add(vec3(r.f.sub(0.5).mul(vec2(r.bay, r.storey)), 0)).toVar(), r.bay, r.storey)
    const on = stepBl(r.footprint.mul(depthReach), REACH.from, REACH.full).mul(windowDepth).mul(cell.lean).toVar()
    If(on.greaterThan(0.01), () => {
      // 깊이 1m를 들어갈 때 칸 좌표가 움직이는 양. 시선의 반대쪽으로 민다
      const slope = r.away.xy.div(r.away.z.max(1e-3)).div(vec2(r.bay, r.storey)).negate().mul(cell.hold).toVar()
      const d0 = r.depthAt(r.f).mul(on).toVar()
      const at = vec2(r.f).toVar()
      const z = float(0).toVar()
      const side = float(0).toVar()
      const beyond = float(0).toVar()
      const isBar = (q: N): N => q.y.greaterThan(0.004).and(q.x.mul(on).lessThan(d0.mul(BAR)))
      const holeAt = (c: N): N => {
        if (!r.fine) return r.depthAt(c)
        const q = r.sunkAt(c).toVar()
        return select(isBar(q), d0.div(on), q.x)
      }
      If(d0.greaterThan(0.004), () => {
        const p1 = r.f.add(slope.mul(d0)).toVar()
        const d1 = holeAt(p1).mul(on).toVar()
        If(d1.greaterThan(d0.sub(0.012)), () => {
          // 유리가 틀보다 더 깊으면 한 번 더 민다
          at.assign(r.f.add(slope.mul(d1)))
          z.assign(d1)
          If(holeAt(at).mul(on).lessThan(d1.sub(0.012)), () => {
            at.assign(p1)
            z.assign(d0)
          })
          if (r.fine) beyond.assign(select(isBar(r.sunkAt(at).toVar()), float(1), float(0)))
        }).Else(() => {
          // 구멍의 옆면에 걸렸다. 공중인 쪽(lo)과 벽 속인 쪽(hi) 사이를 좁힌다
          const lo = float(0).toVar()
          const hi = float(1).toVar()
          Loop(r.fine ? 6 : 4, () => {
            const mid = lo.add(hi).mul(0.5).toVar()
            If(
              holeAt(r.f.add(slope.mul(d0.mul(mid))))
                .mul(on)
                .greaterThan(d0.mul(mid)),
              () => void lo.assign(mid),
            ).Else(() => void hi.assign(mid))
          })
          const air = r.f.add(slope.mul(d0.mul(lo))).toVar()
          const solid = r.f.add(slope.mul(d0.mul(hi))).toVar()
          if (r.fine) {
            // 가로로 옮긴 자리와 세로로 옮긴 자리 가운데 더 얕은(벽인) 쪽이 걸린 면이다. 두 자리의 사이를 그림의 화소보다 넓게 둬야
            // 걸린 자리의 잔 오차로 문설주와 인방이 점점이 뒤섞이지 않는다
            const step = max(slope.abs().mul(d0).mul(0.1), vec2(2 / 256))
              .mul(slope.sign())
              .toVar()
            const across = r.depthAt(air.add(vec2(step.x, 0))).toVar()
            const along = r.depthAt(air.add(vec2(0, step.y))).toVar()
            const jamb = across.lessThanEqual(along)
            side.assign(select(jamb, float(1), float(2)))
            at.assign(air.add(select(jamb, vec2(step.x, 0), vec2(0, step.y))))
          } else {
            // 가로로만 옮겨도 벽 속이면 문설주, 아니면 인방이나 창턱
            side.assign(select(r.depthAt(vec2(solid.x, air.y)).mul(on).lessThan(d0.mul(lo)), float(1), float(2)))
            // 옆면의 색은 걸린 쪽 겉면(벽이나 틀)에서 읽는다
            at.assign(solid.add(slope.mul(d0.mul(0.08))))
          }
          z.assign(d0.mul(r.fine ? lo : hi))
        })
      })
      // 해 쪽으로 나가는 길이 구멍을 벗어나 벽에 걸리면 그늘이다. 인방과 문설주의 그늘이 해를 따라 움직인다
      const lit = float(1).toVar()
      If(r.sun.z.greaterThan(0.02), () => {
        const run = vec2(r.sun.x.div(r.bay), r.sun.y.div(r.storey))
          .div(r.sun.z.max(r.fine ? 0.42 : 0.2))
          .toVar()
        const here = select(side.greaterThan(0.5), r.f.add(slope.mul(z)), at).toVar()
        If(z.greaterThan(0.004), () => {
          if (r.fine) {
            // 해가 비스듬하면 두 점만으로는 문설주의 그늘이 토막 난 띠로 갈라진다. 나가는 길의 네 점에서 그 자리의 시선 높이와 견준다
            for (const s of [0.2, 0.45, 0.7, 0.92]) {
              const need = z.mul(1 - s)
              lit.mulAssign(smoothstep(need.sub(0.035), need.add(0.005), holeAt(here.add(run.mul(z.mul(s)))).mul(on)))
            }
          } else {
            lit.assign(
              smoothstep(0, z.mul(0.5), r.depthAt(here.add(run.mul(z))).mul(on)).mul(
                smoothstep(z.mul(0.15), z.mul(0.45), r.depthAt(here.add(run.mul(z.mul(0.5)))).mul(on)),
              ),
            )
          }
        }).Else(() => {
          // 벽 면에는 벽기둥, 차양, 창대가 그늘을 드리운다
          lit.assign(smoothstep(0.03, 0.1, r.riseAt(here.add(run.mul(0.1))).mul(on)).oneMinus())
        })
      })
      out.assign(vec4(at, z, side.add(lit.mul(0.5)).add(beyond.greaterThan(0.5).select(float(4), float(0)))))
    })
    return out
  })()

/** recess()의 w를 푼다: 옆면 번호와 해가 드는 정도 */
export const unpackSide = (packed: N) => {
  const through = select(packed.greaterThan(3.9), float(1), float(0)).toVar()
  const w = packed.sub(through.mul(4))
  const side = floor(w.add(0.001))
  return {
    jamb: select(side.sub(1).abs().lessThan(0.5), float(1), float(0)),
    lintel: select(side.greaterThan(1.5), float(1), float(0)),
    lit: w.sub(side).mul(2).saturate(),
    /** 방범창의 살 사이로 보이는 유리면 1. 그 자리의 그림에는 살이 그려져 있어 유리로 바꿔 읽는다 */
    through,
  }
}

interface Room {
  /** 유리 면에서의 칸 안 자리 */
  g: N
  bay: N
  storey: N
  eye: N
  /** 방마다의 난수 셋 */
  rnd: N
  shop: N
  /** 1층의 가게 칸이면 1. 진열대는 여기에만 둔다(같은 유리라도 위층은 사무실과 학원이다) */
  counter: N
}

/**
 * 유리 뒤의 방(내부 매핑). 창 한 칸을 방 하나로 보고 시선을 방 안으로 이어 벽·천장·바닥 가운데 먼저 닿는 면을 칠한다. 그림을 읽지 않는다.
 * day = 낮에 바깥에서 보이는 방의 색(바깥 밝기의 몇 %), lamp = 밤에 불 켜진 방의 밝기 무늬(평균 1 안팎)
 */
export const roomBehind = (o: Room) => {
  const deepest = mix(mix(float(3.2), float(6.5), o.rnd.z), float(9), o.shop)
  const from = vec2(o.g.x.mul(o.bay), o.g.y.mul(o.storey))
  const d = vec3(o.eye.x.negate(), o.eye.y.negate(), o.eye.z)
  const tx = select(d.x.greaterThan(0), o.bay.sub(from.x), from.x).div(d.x.abs().max(1e-4))
  const ty = select(d.y.greaterThan(0), o.storey.sub(from.y), from.y).div(d.y.abs().max(1e-4))
  const tz = deepest.div(d.z)
  const t = min(min(tx, ty), tz).toVar('roomReach')
  const hit = vec3(from.add(d.xy.mul(t)), d.z.mul(t)).toVar('roomHit')
  const deep = hit.z.div(deepest).saturate()
  const back = select(tz.lessThanEqual(min(tx, ty)), float(1), float(0))
  const flat = select(ty.lessThan(min(tx, tz)), float(1), float(0))
  const ceiling = flat.mul(select(d.y.greaterThan(0), float(1), float(0)))
  const ground = flat.sub(ceiling)
  const bx = hit.x.div(o.bay)
  const by = hit.y.div(o.storey)
  const paper = mix(vec3(0.62, 0.6, 0.55), vec3(0.5, 0.52, 0.55), o.rnd.x)
  let tone: N = paper.mul(mix(float(0.9), float(0.6), back))
  tone = mix(tone, vec3(0.78, 0.78, 0.76), ceiling)
  tone = mix(tone, mix(vec3(0.36, 0.27, 0.2), vec3(0.3, 0.3, 0.3), o.rnd.y), ground)
  // 안쪽 벽의 문과 장. 가게는 진열대의 가로 줄
  const door = stepBl(bx.sub(o.rnd.x.mul(0.5).add(0.25)).abs(), 0.16, 0.14).mul(stepBl(by, 0.76, 0.74))
  const chest = stepBl(bx.sub(o.rnd.y.mul(0.6).add(0.2)).abs(), 0.2, 0.18).mul(stepBl(by, 0.42, 0.4))
  const shelf = stepBl(by.mul(4).fract().sub(0.5).abs(), 0.3, 0.36).mul(stepBl(by, 0.8, 0.78))
  tone = mix(tone, tone.mul(0.45), max(door, chest).mul(o.shop.oneMinus()).add(shelf.mul(o.shop).mul(0.6)).mul(back))
  // 가게 안쪽 벽과 옆벽의 진열대: 선반 다섯 단에 색이 다른 물건. 고른 황토색 벽이면 유리 뒤에 골판지를 세운 것처럼 보인다
  const along = mix(hit.z.mul(2.6), hit.x.mul(5.5), back).add(o.rnd.x.mul(37))
  const tier = by.mul(8)
  const goods = hash3(uvec3(uint(floor(along).add(512)), uint(floor(tier).add(8)), uint(floor(o.rnd.z.mul(4096)))))
  const stocked = o.counter
    .mul(flat.oneMinus())
    .mul(stepBl(by, 0.1, 0.12))
    .mul(stepBl(by, 0.76, 0.74))
    .mul(stepBl(tier.fract(), 0.12, 0.16))
    .mul(stepBl(along.fract(), 0.06, 0.1))
    .mul(stepBl(tier.fract(), goods.z.mul(0.35).add(0.62), goods.z.mul(0.35).add(0.58)))
    .mul(select(o.rnd.y.lessThan(0.7), float(1), float(0)))
  // 같은 물건을 서너 개씩 잇대어 놓는다. 한 개마다 색이 다르면 색종이 격자로 보인다. 포장은 갈색과 회백색이 많고 짙은 색은 드물다
  const row = hash3(uvec3(uint(floor(along.div(3.6)).add(512)), uint(floor(tier).add(8)), uint(floor(o.rnd.z.mul(4096)).add(77))))
  const pack = mix(vec3(0.5, 0.47, 0.4), vec3(0.2, 0.13, 0.08), row.x)
  const loud = select(row.z.lessThan(0.45), vec3(0.34, 0.07, 0.05), select(row.z.lessThan(0.75), vec3(0.42, 0.28, 0.07), vec3(0.07, 0.14, 0.1)))
  const muted = mix(pack, loud, select(row.y.lessThan(0.3), float(0.85), float(0))).mul(goods.x.mul(0.3).add(0.8))
  tone = mix(tone, muted.mul(0.8), stocked.mul(0.8))
  // 낮의 방은 창에서 멀수록 어둡다. 창가 바닥에만 빛이 든다
  const reach = mix(mix(float(0.14), float(0.03), deep), mix(float(0.5), float(0.34), deep), o.shop).mul(ground.mul(deep.oneMinus()).mul(0.6).add(1))
  // 밤의 방: 천장등 둘레가 가장 밝고 바닥과 먼 벽은 어둡다
  const lampSpot = stepBl(vec2(bx.sub(0.5), deep.sub(0.45)).length(), 0.5, 0.05)
  const lamp = mix(mix(float(0.8), float(0.5), ground), lampSpot.mul(1.6).add(0.9), ceiling)
    .mul(mix(float(1), float(0.75), back.mul(max(door, chest))))
    .mul(mix(float(1.15), float(0.8), deep))
  return { day: tone.mul(reach), lamp }
}
