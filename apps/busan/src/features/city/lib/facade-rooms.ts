import { type DataArrayTexture } from 'three/webgpu'
import { hash3, stepBl } from '../../../shared/tsl/math'
import { Fn, If, exp, float, floor, fract, max, min, mix, select, texture, uint, uniform, uvec3, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { ROOM_CUTS, type RoomLayers } from './room-kinds'

/** 가게 안의 실내 그림을 끄는 스위치. 0이면 셈으로 그린 진열대(facade-relief.ts의 roomBehind)로 돌아간다 */
export const shopRooms = uniform(1)
/** 낮에 켜 둔 천장등을 받은 흰 벽이 화면에서 갖는 밝기(노출을 곱한 값). 볕 든 흰 벽이 1쯤이고 번짐의 문턱은 9다 */
export const shopDaylight = uniform(0.5)

/** 창 칸이 화소 몇 개보다 커야 실내를 그리는지(칸 / 화소). 더 작아지면 평균색이다 */
const SMALL = { from: 0.1, to: 0.22 } as const
/** 천장의 높이, 안쪽 벽까지의 깊이, 가운데 놓인 것까지의 깊이(m) */
const ROOM = { ceiling: 2.9, back: [3.4, 6.2], middle: [0.9, 1.9] } as const
/** 실내 그림의 평균 밝기. 멀리서는 이 값 하나로, 밤에는 이 값으로 나눠 창 불빛의 세기를 지킨다 */
const MEAN = 0.32

interface Shop {
  a: DataArrayTexture
  b: DataArrayTexture
  rooms: RoomLayers
  /** 유리 면의 자리(칸의 왼쪽 아래에서 m) */
  at: N
  bay: N
  storey: N
  /** 벽의 틀에서 본 시선(facade-relief.ts의 wallFrame) */
  eye: N
  /** 카메라까지의 거리(m) */
  away: N
  /** 칸마다의 정수 열쇠 */
  key: N
  /** 실제 가게의 업종 번호(shop_rooms.py의 KINDS). 모르면 -1 */
  kind: N
  /** 화소 하나가 유리 면에서 덮는 폭(m): 가로 화소와 세로 화소의 (u, v) */
  px: N
  py: N
  /** 칸 / 화소 */
  footprint: N
  /** 이 칸이 가게 앞이면 1 */
  on: N
}

const cut = (roll: N): N => ROOM_CUTS.slice(0, -1).reduceRight<N>((acc, c, i) => select(roll.lessThan(c), float(i), acc), float(ROOM_CUTS.length - 1))

/**
 * 가게 유리 뒤: 안쪽 벽, 가운데 놓인 것(진열대, 식탁), 옆벽, 바닥과 천장등. 시선을 방 안으로 이어 면마다 그림을 읽으므로 걸으면 겹이 어긋난다.
 * inside = 천장등을 받은 실내의 밝기(선형, 흰 벽 1 안팎), near = 창가의 낮 빛이 닿는 정도, stuck = 유리에 붙인 시트와 종이(rgb, 덮임), open = 등을 켠 가게면 1
 */
export const shopInterior = (o: Shop) => {
  const rnd = hash3(uvec3(o.key, uint(311), uint(17))).toVar('shopRnd')
  const rnd2 = hash3(uvec3(o.key, uint(47), uint(823))).toVar('shopRnd2')
  const kind = select(o.kind.lessThan(-0.5), cut(rnd.x), o.kind.min(o.rooms.layers / 2 - 1))
  const layer = kind.mul(2).add(o.rooms.first).toVar('shopLayer')
  const shown = o.on
    .mul(shopRooms)
    .mul(stepBl(o.footprint, SMALL.to, SMALL.from))
    .toVar('shopShown')
  const { wide, tall } = o.rooms
  /** 가로로 되풀이되는 그림의 자리. 세로는 끝의 줄이 이어진다(천장까지는 벽색, 매단 등은 줄) */
  const uvOf = (u: N, v: N): N => vec2(fract(u.div(wide)), v.div(tall).clamp(0.004, 0.996))
  const read = (t: DataArrayTexture, extra: number, u: N, v: N, k: N): N =>
    texture(t, uvOf(u, v))
      .depth(layer.add(extra))
      .grad(o.px.mul(k).div(vec2(wide, tall)), o.py.mul(k).div(vec2(wide, tall)))
  // 등의 색: 형광등의 흰빛과 전구색 사이
  const lampTone = mix(vec3(1.0, 0.99, 0.95), vec3(1.08, 0.93, 0.72), rnd2.x.mul(rnd2.x))

  const seen = Fn(() => {
    const out = vec4(lampTone.mul(MEAN), 0.35).toVar()
    If(shown.greaterThan(0.01), () => {
      const flip = select(rnd.y.lessThan(0.5), float(-1), float(1)).toVar()
      const shift = rnd.z.mul(wide).toVar()
      const d = vec3(o.eye.x.negate(), o.eye.y.negate(), o.eye.z).toVar()
      const ceiling = float(ROOM.ceiling).min(o.storey).toVar()
      const y0 = o.at.y.min(ceiling.sub(0.02)).toVar()
      const back = mix(float(ROOM.back[0]), float(ROOM.back[1]), rnd2.y).toVar()
      const mid = mix(float(ROOM.middle[0]), float(ROOM.middle[1]), rnd2.z).toVar()
      const tx = select(d.x.greaterThan(0), o.bay.sub(o.at.x), o.at.x).div(d.x.abs().max(1e-4)).toVar()
      const ty = select(d.y.greaterThan(0), ceiling.sub(y0), y0).div(d.y.abs().max(1e-4)).toVar()
      const tz = back.div(d.z).toVar()
      const t = min(min(tx, ty), tz).toVar()
      const hit = vec3(o.at.x, y0, 0).add(d.mul(t)).toVar()
      const grow = (s: N): N => s.div(o.away.max(1)).add(1)
      const c = vec3(0).toVar()
      If(tz.lessThanEqual(t.add(1e-4)), () => {
        c.assign(read(o.a, 0, hit.x.mul(flip).add(shift), hit.y, grow(t)).rgb)
        c.mulAssign(c)
      })
        .ElseIf(tx.lessThanEqual(t.add(1e-4)), () => {
          // 옆벽은 비스듬히 보여 가로로 더 넓게 덮인다
          c.assign(read(o.a, 1, hit.z.add(shift), hit.y, grow(t).mul(d.z.div(d.x.abs().max(0.12)).clamp(1, 4))).rgb)
          c.mulAssign(c)
          c.mulAssign(0.82)
        })
        .ElseIf(d.y.greaterThan(0), () => {
          // 천장: 유리와 나란한 형광등 줄. 등은 흰 벽보다 몇 배 밝다
          const row = hit.z.sub(0.7).div(1.5)
          const tube = stepBl(row.fract().sub(0.5).abs().mul(1.5), 0.1, 0.07).mul(stepBl(hit.x.div(1.6).fract().sub(0.5).abs(), 0.42, 0.4))
          c.assign(mix(vec3(0.5, 0.49, 0.47), vec3(3.2, 3.15, 3), tube))
        })
        .Else(() => {
          // 바닥: 타일이나 나무. 광을 낸 바닥이라 안쪽 벽의 밝기가 옅게 비친다
          const floorTone = mix(vec3(0.42, 0.4, 0.37), vec3(0.24, 0.15, 0.09), stepBl(rnd2.x, 0.5, 0.6))
          const joint = max(stepBl(hit.x.div(0.45).fract().sub(0.5).abs(), 0.48, 0.495), stepBl(hit.z.div(0.45).fract().sub(0.5).abs(), 0.48, 0.495))
          c.assign(floorTone.mul(joint.mul(0.25).oneMinus()).add(vec3(0.1).mul(hit.z.div(back))))
        })
      // 가운데 놓인 것이 시선을 먼저 막는다
      const tm = mid.div(d.z).toVar()
      const near = hit.z.toVar()
      If(tm.lessThan(t), () => {
        const p = vec2(o.at.x, y0).add(d.xy.mul(tm)).toVar()
        const m = read(o.b, 0, p.x.mul(flip).add(shift.mul(1.7)), p.y, grow(tm)).toVar()
        c.assign(mix(c, m.rgb.mul(m.rgb), m.a))
        near.assign(mix(near, mid, m.a))
      })
      out.assign(mix(out, vec4(c.mul(lampTone), exp(near.div(-1.6))), shown))
    })
    return out
  })().toVar('shopSeen')

  const stuck = Fn(() => {
    const out = vec4(0).toVar()
    // 가게 넷에 하나는 유리에 아무것도 붙이지 않는다
    If(shown.greaterThan(0.01).and(rnd2.z.lessThan(0.76)), () => {
      const s = read(o.b, 1, o.at.x.add(rnd.y.mul(wide)), o.at.y.sub(rnd2.y.mul(0.16)), float(1)).toVar()
      // 같은 시트라도 가게마다 색이 조금씩 바래 있다
      const faded = mix(s.rgb.mul(s.rgb), vec3(0.42, 0.41, 0.39), rnd.z.mul(0.45))
      out.assign(vec4(faded, s.a.mul(shown)))
    })
    return out
  })().toVar('shopStuck')

  return {
    inside: seen.rgb,
    near: seen.a,
    stuck,
    /** 낮에도 가게 대부분은 등을 켠다. 닫았거나 끈 곳은 어둡다 */
    open: mix(float(0.1), mix(float(0.7), float(1.15), rnd.z), select(fract(rnd.x.mul(97)).lessThan(0.84), float(1), float(0))),
    /** 밤의 창 불빛에 곱하는 무늬(평균 1) */
    lamp: seen.rgb.div(MEAN).min(3.2),
  }
}

/** 칸의 정수 열쇠. 층이 달라도 값이 갈린다 */
export const shopKey = (col: N, row: N, wall: N): N => {
  const h = hash3(uvec3(uint(col.add(4096)), uint(row.add(4096)), wall.add(uint(1187))))
  return uint(floor(h.x.mul(65535)))
}
