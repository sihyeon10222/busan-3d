import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import { hash3 } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  abs,
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  ivec2,
  log2,
  max,
  min,
  mix,
  normalWorldGeometry,
  positionWorld,
  saturate,
  screenCoordinate,
  select,
  sin,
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
import { signGlow, world } from '../../../shared/tsl/world'
import { applyCityLight, wallAttributes } from './facade-material'
import { Discard, Loop, textureLoad } from './nodes'
import { withBoards } from './sign-boards'
import type { SignData } from './sign-data'
import { LAYER, RECORD, SIGN } from './sign-record'
import { noise } from './surface-common'

/** 채널 글자가 튀어나온 옆면과 그림자를 끄는 스위치(1 켬). 처음 값은 기기 단계가 정한다 */
export const signRelief = uniform(1)
/** 글자를 끄는 스위치. 0이면 모든 간판이 평균색 판이 된다 */
export const signText = uniform(1)

/** 간판의 짧은 쪽이 화면에서 이 화소 수보다 작으면 글자를 읽지 않고 평균색만 쓴다. 두 값 사이에서 섞는다 */
const LEGIBLE = { from: 4, to: 8 } as const
/** 채널 글자가 판에서 튀어나온 두께(m)와, 그 옆면을 그리기 시작하는 화면 크기(글자 칸의 화소) */
const RISE = { depth: 0.07, from: 30, to: 60 } as const
/** 새 아크릴과 천의 흰색도 반사율이 0.75 안팎이다 */
const WHITE = 0.76

/**
 * 간판(재질 2)과 아파트의 동 번호(5). 글자는 그림이 아니라 간판마다의 기록(sign-record.ts)과 글자 거리장에서 화소마다 셈한다.
 * 그래서 코앞에서도 가장자리가 또렷하고, 이름이 9만 개여도 그림이 늘지 않는다.
 */
export const createSignMaterial = (data: SignData) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'sign'
  signRelief.value = device.signs.relief ? 1 : 0
  m.userData.switches = { signRelief, signText }
  m.userData.signs = data
  m.positionNode = withBoards()
  const at = wallAttributes()
  const base = uniform(0).onObjectUpdate(({ object }: { object: { userData: { record?: number } } }) => object.userData.record ?? -1)
  const local = varying(attribute('uvw', 'vec4')).xy
  const size = vec2(at.bay, at.storey).max(0.05)
  const isDigit = at.mat.equal(uint(5))
  const is = (k: number) => at.fam.equal(uint(k))
  const bare = is(SIGN.window).or(is(SIGN.letters)).toVar('signBare')
  // 난수는 벽색의 넷째 값에 실려 온다. 간판마다 하나다
  const lot = at.age
  const { cell, em, spread, margin, unit } = RECORD

  /** 거리장 값(0~1). id = 글자 번호, c = 칸 안의 자리(왼쪽 위 원점), tpp = 화소 하나가 덮는 그림 화소 */
  const field = (id: N, c: N, tpp: N) => {
    const n = id.shiftRight(uint(2))
    const cols = uint(data.grid.x)
    const uv = vec2(float(n.mod(cols)), float(n.div(cols)))
      .add(c.clamp(0.02, 0.98))
      .div(data.grid)
    const s = data.letters.sample(uv).level(log2(tpp.max(1)).sub(0.4).clamp(0, 3))
    const k = id.bitAnd(uint(3))
    return dot(s, vec4(select(k.equal(uint(0)), 1, 0), select(k.equal(uint(1)), 1, 0), select(k.equal(uint(2)), 1, 0), select(k.equal(uint(3)), 1, 0)))
  }
  const cover = (s: N, tpp: N, grow: N | number = 0) =>
    saturate(
      s
        .sub(0.5)
        .mul(2 * spread)
        .add(grow)
        .div(tpp)
        .add(0.5),
    )
  const inBox = (c: N, pad: N | number = 0) =>
    c.x
      .greaterThan(float(0).sub(pad))
      .and(c.x.lessThan(float(1).add(pad)))
      .and(c.y.greaterThan(float(0).sub(pad)))
      .and(c.y.lessThan(float(1).add(pad)))

  /** rgb = 색(선형), a = 스스로 빛나는 몫(0~1) */
  const painted = Fn(() => {
    const p = vec2(local.x, local.y.oneMinus()).toVar()
    // 화소 하나가 덮는 간판의 몫
    const gx = dFdx(p).toVar()
    const gy = dFdy(p).toVar()
    const px = vec2(vec2(gx.x, gy.x).length(), vec2(gx.y, gy.y).length()).max(1e-5).toVar()
    const across = min(float(1).div(px.x), float(1).div(px.y)).toVar()
    // 멀리서는 평균색이다. 빛나는 색도 평균을 쓰므로 그 비를 넷째 값으로 준다
    const far = vec4(
      at.color,
      dot(at.accent, vec3(0.33))
        .div(dot(at.color, vec3(0.33)).max(0.004))
        .min(1),
    ).toVar()
    // 기록이 없는 옛 간판 면은 회색 판으로 둔다
    far.assign(select(is(0).and(isDigit.not()), vec4(0.4, 0.4, 0.39, 0), far))
    const out = far.toVar()
    const legible = smoothstep(LEGIBLE.from, LEGIBLE.to, across)
      .mul(data.ready)
      .mul(signText)
      .mul(select(base.greaterThanEqual(0), 1, 0))
      .toVar()
    const front = at.fam.greaterThan(uint(0)).and(at.fam.lessThan(uint(SIGN.side)))
    If(isDigit, () => {
      // 동 번호: 면의 가로 자리가 숫자를 가리킨다(k / 10 ~ (k + 1) / 10)
      const t = local.x.mul(10).toVar()
      const k = floor(t.min(9.999))
      const c = vec2(
        t
          .sub(k)
          .sub(0.5)
          .mul(0.62 / em)
          .add(0.5),
        p.y
          .sub(0.5)
          .mul(0.93 / em)
          .add(0.5),
      )
      const tpp = px.y.mul((0.93 / em) * cell)
      const ink = cover(field(uint(data.digits.element(uint(k))), c, tpp), tpp).mul(data.ready)
      out.assign(vec4(mix(at.color, at.accent, ink), 0))
    })
      .ElseIf(front.and(legible.greaterThan(0.001)), () => {
        const start = at.seed.mul(uint(unit)).toVar()
        const read = (k: N) => {
          const a = start.add(k).toVar()
          return textureLoad(data.records, ivec2(a.bitAnd(uint(LAYER.width - 1)), a.div(uint(LAYER.width)).bitAnd(uint(LAYER.height - 1)))).depth(
            uint(base).add(a.div(uint(LAYER.width * LAYER.height))),
          )
        }
        const head = read(uint(0)).toVar()
        const ranges = read(uint(1)).toVar()
        const rgb = (w: N) =>
          vec3(float(w.shiftRight(uint(16)).bitAnd(uint(255))), float(w.shiftRight(uint(8)).bitAnd(uint(255))), float(w.bitAnd(uint(255)))).div(255)
        const pal = (i: N) => rgb(select(i.equal(uint(0)), head.x, select(i.equal(uint(1)), head.y, select(i.equal(uint(2)), head.z, head.w))))
        const channel = head.x.shiftRight(uint(24)).equal(uint(1)).or(is(SIGN.letters)).toVar()
        const shapes = head.y.shiftRight(uint(24)).toVar()
        const tall = head.w.shiftRight(uint(24)).equal(uint(1))
        // 글자의 앞면은 판에서 떠 있다. 시선이 앞면과 만나는 자리와, 해를 등진 쪽으로 밀린 그림자의 자리를 구한다
        const n = normalWorldGeometry
        const right = vec3(n.z, 0, n.x.negate())
        const eye = cameraPosition.sub(positionWorld).normalize()
        const slide = (d: N) => vec2(dot(d, right), d.y.negate()).div(dot(d, n).max(0.18)).mul(RISE.depth).div(size)
        const letterPx = across.mul(0.55)
        const rise = smoothstep(RISE.from, RISE.to, letterPx)
          .mul(signRelief)
          .mul(select(channel, 1, 0))
          .toVar()
        const lift = slide(eye).mul(rise).toVar()
        const sunny = smoothstep(0.02, 0.2, dot(world.sunDir, n))
        const cast = slide(world.sunDir).mul(rise).toVar()

        const col = pal(uint(0)).toVar()
        const lit = select(channel, float(0), float(0.59)).toVar()
        const ink = float(0).toVar()
        const box = (w: N) =>
          vec2(float(w.bitAnd(uint(65535))), float(w.shiftRight(uint(16))))
            .div(65535)
            .mul(1 + 2 * margin)
            .sub(margin)
        Loop({ start: uint(0), end: shapes, type: 'uint', condition: '<' }, ({ i }: { i: N }) => {
          const it = read(i.add(uint(2))).toVar()
          const x = box(it.x).toVar()
          const y = box(it.y).toVar()
          const type = it.z.shiftRight(uint(4)).bitAnd(uint(15))
          // 가장자리는 화소 폭만큼 부드럽다
          const flat = saturate(min(p.x.sub(x.x), x.y.sub(p.x)).div(px.x).add(0.5)).mul(saturate(min(p.y.sub(y.x), y.y.sub(p.y)).div(px.y).add(0.5)))
          const mid = vec2(x.x.add(x.y), y.x.add(y.y)).mul(0.5)
          const half = vec2(x.y.sub(x.x), y.y.sub(y.x)).mul(0.5)
          const disc = saturate(float(1).sub(p.sub(mid).div(half).length()).mul(half.y).div(px.y).add(0.5))
          const fade = saturate(p.x.sub(0.25).div(0.65))
          const c = pal(it.z.bitAnd(uint(15))).mul(
            select(type.equal(uint(2)), mix(float(1), float(it.z.shiftRight(uint(8)).bitAnd(uint(255))).div(128), fade), float(1)),
          )
          col.assign(mix(col, c, select(type.equal(uint(3)), disc, flat)))
        })
        // 살필 글자의 범위: 글자가 떠 있으면 앞면의 자리까지 본다
        const range = (q: N) => {
          const k = uint(saturate(select(tall, q.y, q.x)).mul(7.999))
          const w = select(k.lessThan(uint(2)), ranges.x, select(k.lessThan(uint(4)), ranges.y, select(k.lessThan(uint(6)), ranges.z, ranges.w)))
          return w.shiftRight(k.bitAnd(uint(1)).mul(uint(16))).bitAnd(uint(65535))
        }
        const a = range(p).toVar()
        const b = range(p.add(lift)).toVar()
        const first = min(a.bitAnd(uint(255)), b.bitAnd(uint(255)))
        const last = max(a.shiftRight(uint(8)), b.shiftRight(uint(8)))
        Loop({ start: first.toVar(), end: last.toVar(), type: 'uint', condition: '<' }, ({ i }: { i: N }) => {
          const it = read(i.add(shapes).add(uint(2))).toVar()
          const x = box(it.x).toVar()
          const y = box(it.y).toVar()
          const span = vec2(x.y.sub(x.x), y.y.sub(y.x)).max(1e-5).toVar()
          const at0 = p.sub(vec2(x.x, y.x)).div(span).toVar()
          // 작은 글자는 그만큼 얇다. 큰 글자와 같은 두께로 두면 비스듬히 볼 때 획이 겹쳐 두 번 적힌 것처럼 보인다
          const thick = span.y.mul(size.y).div(0.5).min(1).toVar()
          const up = lift.mul(thick).div(span).toVar()
          If(inBox(at0.add(up.mul(0.5)), abs(up.x).max(abs(up.y)).mul(0.5).add(0.02)), () => {
            const id = it.z.shiftRight(uint(8)).toVar()
            const turned = it.z.shiftRight(uint(7)).bitAnd(uint(1)).equal(uint(1))
            const way = (c: N) => select(turned, vec2(c.y, c.x.oneMinus()), c)
            const tpp = max(px.x.div(span.x), px.y.div(span.y)).mul(cell).toVar()
            const get = (c: N) => select(inBox(c), field(id, way(c), tpp), float(0))
            const face = get(at0.add(up)).toVar()
            const c = pal(it.z.bitAnd(uint(15))).toVar()
            const edge = it.z.shiftRight(uint(4)).bitAnd(uint(7)).toVar()
            If(rise.greaterThan(0.01), () => {
              const shade = cover(get(at0.add(cast.mul(thick).div(span))), tpp)
                .mul(sunny)
                .mul(0.62)
                .max(smoothstep(0.1, 0.6, get(at0)).mul(0.25))
                .mul(rise)
              col.mulAssign(shade.oneMinus())
              const wall = max(cover(get(at0.add(up.mul(0.33))), tpp), cover(get(at0.add(up.mul(0.67))), tpp)).toVar()
              col.assign(mix(col, c.mul(0.42).add(0.06), wall))
              ink.assign(max(ink, wall))
            })
            If(edge.greaterThan(uint(0)), () => {
              const k = cover(face, tpp, 0.05 * (cell / em))
              col.assign(mix(col, pal(edge.sub(uint(1))), k))
              ink.assign(max(ink, k))
              lit.assign(mix(lit, float(0.8), k))
            })
            // 밤의 채널 글자는 둘레의 판에 빛이 번진다
            const halo = smoothstep(0, 0.5, face)
              .mul(world.night)
              .mul(select(channel, 0.35, 0))
            col.assign(mix(col, c, halo.mul(0.5)))
            lit.assign(max(lit, halo))
            const k = cover(face, tpp).toVar()
            col.assign(mix(col, c, k))
            lit.assign(mix(lit, float(1), k))
            ink.assign(max(ink, k))
          })
        })
        If(bare, () => {
          // 바탕 없이 선 글자. 가까이서는 획만 남기고, 획이 화소보다 가늘어지면 점으로 솎는다
          const thin = hash3(uvec3(uint(screenCoordinate.x), uint(screenCoordinate.y), uint(77))).x
          If(ink.lessThan(mix(thin.mul(0.6).add(0.2), float(0.5), legible)), () => {
            Discard()
          })
        }).Else(() => {
          // 판의 테: 판류형은 알루미늄, 채널 글자의 판은 바탕보다 어두운 선
          const d = min(min(p.x, p.x.oneMinus()).mul(size.x), min(p.y, p.y.oneMinus()).mul(size.y))
          const rim = saturate(float(0.024).sub(d).div(px.y.mul(size.y)).add(0.5)).mul(select(is(SIGN.round), 0, 1))
          col.assign(mix(col, select(channel, col.mul(0.7), vec3(0.72, 0.73, 0.73)), rim))
          lit.mulAssign(rim.oneMinus())
          // 속의 등은 가운데가 밝다
          lit.mulAssign(select(channel, float(1), sin(p.y.mul(3.1416)).mul(0.22).add(0.8)))
        })
        // 낡은 판은 바래고 윗변에서 빗물 자국이 내려온다
        const old = lot
          .mul(lot)
          .mul(select(channel, 0.35, 1))
          .toVar()
        const grey = dot(col, vec3(0.3, 0.59, 0.11))
        col.assign(mix(col, mix(vec3(grey), vec3(0.8, 0.8, 0.77), 0.35), old.mul(0.22)))
        const along = positionWorld.x.add(positionWorld.z)
        const drip = noise('z', vec2(along.mul(2.6), positionWorld.y.mul(0.22)), 1)
        const dust = noise('x', vec2(along, positionWorld.y.mul(1.7)), 0.8)
        col.mulAssign(
          float(1)
            .sub(smoothstep(0.52, 0.78, drip).mul(p.y.oneMinus().mul(0.7).add(0.3)).mul(old.mul(0.3).add(0.06)))
            .sub(dust.sub(0.5).mul(0.14)),
        )
        col.mulAssign(mix(float(1.03), float(0.95), p.y))
        out.assign(mix(far, vec4(col.max(0).pow(2.2), lit), legible))
      })
      .ElseIf(bare, () => {
        // 글자만 선 간판은 멀어지면 획의 몫만큼 점으로 남는다
        If(hash3(uvec3(uint(screenCoordinate.x), uint(screenCoordinate.y), uint(77))).x.greaterThan(0.36), () => {
          Discard()
        })
      })
    return out
  })().toVar('signPaint')

  const color = painted.rgb.mul(WHITE)
  m.colorNode = color
  m.roughnessNode = select(isDigit, float(0.8), select(is(SIGN.side), float(0.5), lot.mul(0.2).add(0.34)))
  // 밤의 간판은 스스로 빛난다. 난수에 따라 밝기가 다르고 일부는 꺼져 있다
  // 흰 바탕의 판류형은 넓은 면이 통째로 빛나 글자를 삼킨다. 밝은 판일수록 눌러 글자가 남게 한다
  const full = painted.rgb.mul(painted.a)
  const raw = full.div(
    dot(full, vec3(0.3, 0.59, 0.11))
      .mul(0.9)
      .add(1),
  )
  const glow = mix(raw.mul(0.0124), signGlow(raw, lot), world.night)
  applyCityLight(m, color, select(isDigit, vec3(0), glow))
  return m
}
