import { DoubleSide, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  abs,
  dFdx,
  dFdy,
  float,
  fract,
  max,
  mix,
  output,
  positionWorld,
  saturate,
  select,
  sin,
  smoothstep,
  uint,
  vec2,
  vec3,
} from '../../../shared/tsl/tsl'
import { normalWorldGeometry, property, vec4 } from './nodes'
import { LAYER as L, flatWorld, noise, tiltNormal, wallFrame, type Surfaces } from './surfaces'
import { PLAIN, UV, zoneAttributes } from './vertex'
import { glint } from './window-cards'
import { decodeNits, nits, type ZoneLight } from './zone-light'

/** 칠한 금속, 콘크리트, 글자, 셔터, 천, 실내 벽처럼 색이 면에 있는 것들. gloss면 둘레를 비춘다(거울 공, 반짝이는 도장). */
export const createPlainMaterial = (s: Surfaces, light: ZoneLight, gloss = false) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  // 이름에 frame·decal·ground가 들면 바다의 반사 그림(sea/lib/mirror.ts)이 건너뛴다. 벽만 비치면 충분하고, 모두 비추면 그리기가 70번 는다
  m.name = gloss ? 'zone-gloss-frame' : 'zone-plain-frame'
  const at = zoneAttributes()
  const is = (k: number) => at.kind.equal(uint(k))
  const rough = property('float', 'zPlainRough')
  const metal = property('float', 'zPlainMetal')
  const slope = property('vec2', 'zPlainSlope')
  const f0 = property('float', 'zPlainF0')
  const color = Fn(() => {
    const c = at.color.toVar()
    const w = flatWorld(normalWorldGeometry).toVar()
    const gx = dFdx(w).toVar()
    const gy = dFdy(w).toVar()
    const uv = at.uv.mul(UV.wall).toVar()
    const n1 = noise('y', w, 1.1).toVar()
    const f = noise('w', w, 23).toVar()
    rough.assign(at.par.x)
    metal.assign(at.par.y)
    slope.assign(vec2(0))
    f0.assign(1)
    const va = at.par.z
    If(is(PLAIN.conc).or(is(PLAIN.quay)), () => {
      const size = s.sizeOf(L.concrete)
      const t = s.shade(w.div(size), L.concrete, gx.div(size), gy.div(size))
      const run = noise('z', vec2(w.x.mul(4), w.y.mul(0.4)), 1)
      c.mulAssign(
        mix(float(1), t, 0.8)
          .mul(n1.mul(0.32).add(0.84))
          .mul(
            va
              .mul(0.55)
              .mul(stepBl(run, 0.52, 0.78))
              .oneMinus(),
          ),
      )
      slope.assign(s.relief(w.div(size), float(L.concrete), gx.div(size), gy.div(size)).mul(s.slopeOf(L.concrete)))
      If(is(PLAIN.quay), () => {
        // 호안 옹벽: 아래로 갈수록 물때가 검고 이음이 6m마다 있다
        const y = positionWorld.y.add(n1.sub(0.5).mul(0.5))
        c.mulAssign(
          stepBl(abs(fract(uv.x.div(6)).sub(0.5)), 0.4965, 0.4985)
            .mul(0.55)
            .oneMinus(),
        )
        const tide = stepBl(y, 1.05, 0.45)
        c.assign(mix(c, vec3(0.072, 0.066, 0.052), tide.mul(0.8)))
        c.assign(mix(c, vec3(0.03, 0.034, 0.02), stepBl(y, 0.55, 0.1).mul(0.8)))
        rough.assign(mix(float(0.88), float(0.5), tide))
      })
    })
      .ElseIf(is(PLAIN.shutter), () => {
        const run = noise('z', vec2(uv.x.mul(7), uv.y.mul(0.5)), 1)
        const low = stepBl(uv.y, 0.5, 0.02)
        const rust = stepBl(noise('z', w, 9), 0.66, 0.74)
          .mul(stepBl(uv.y, 0.9, 0.1))
          .mul(0.8)
        c.mulAssign(
          n1
            .mul(0.3)
            .add(0.82)
            .mul(stepBl(run, 0.5, 0.78).mul(0.3).oneMinus())
            .mul(low.mul(0.45).oneMinus()),
        )
        c.assign(mix(c, vec3(0.17, 0.065, 0.024), rust))
        rough.assign(saturate(at.par.y.add(n1.mul(0.15)).add(rust.mul(0.4))))
        metal.assign(at.par.z.mul(rust.oneMinus()))
      })
      .ElseIf(is(PLAIN.cover), () => {
        // 창 가림: 롤, 가로 살, 커튼, 얇은 커튼
        const k = at.par.x.mul(3)
        const slat = fract(uv.y.div(0.025))
        const px = max(gx.length(), gy.length())
        const fine = smoothstep(0.004, 0.014, px).oneMinus()
        const ven = select(abs(k.sub(1)).lessThan(0.5), float(1), float(0))
        const cloth = select(k.greaterThan(1.5), float(1), float(0))
        const fold = sin(uv.x.mul(52).add(noise('y', vec2(uv.x.mul(3), uv.y.mul(0.4).add(at.par.y.mul(9))), 1).mul(7)))
        c.mulAssign(mix(float(1), mix(float(0.92), stepBl(slat, 0, 0.75).mul(0.55).add(0.55), fine), ven).mul(mix(float(1), fold.mul(0.22).add(0.78), cloth)))
        rough.assign(0.85)
        metal.assign(0)
      })
      .ElseIf(is(PLAIN.fabric), () => {
        const stripe = select(fract(uv.x.div(0.24)).greaterThan(0.5), float(1), float(0)).mul(step01(at.par.x))
        c.assign(mix(c, vec3(0.62, 0.6, 0.55), stripe).mul(n1.mul(0.36).add(0.8)))
        rough.assign(0.9)
        metal.assign(0)
      })
      .ElseIf(is(PLAIN.inner), () => {
        const tile = max(stepBl(abs(fract(uv.x.div(0.45)).sub(0.5)), 0.48, 0.5), stepBl(abs(fract(uv.y.div(0.45)).sub(0.5)), 0.48, 0.5)).mul(at.par.y)
        c.mulAssign(tile.mul(0.4).oneMinus().mul(0.8))
        metal.assign(0)
      })
      .ElseIf(is(PLAIN.roof), () => {
        const n0 = noise('x', w, 0.2)
        const hole = stepBl(n1.mul(0.6).add(n0.mul(0.5)), 0.62, 0.7)
          .mul(at.par.z)
          .mul(step01(at.par.x).oneMinus())
        const pool = stepBl(n0, 0.56, 0.66).mul(0.35)
        c.mulAssign(n1.mul(0.3).add(0.82))
        c.assign(mix(c, vec3(0.26, 0.25, 0.23), hole).mul(pool.mul(0.6).oneMinus()))
        rough.assign(mix(float(0.72), float(0.35), pool))
        metal.assign(0)
      })
      .ElseIf(is(PLAIN.wood), () => {
        const grain = noise('z', vec2(w.x.mul(3), w.y.mul(34)), 1)
        c.mulAssign(grain.mul(0.75).add(0.62).mul(n1.mul(0.3).add(0.85)))
      })
      .ElseIf(is(PLAIN.soil), () => {
        const n2 = noise('w', w, 34)
        const litter = saturate(stepBl(noise('z', w.mul(vec2(20, 2)), 1), 0.5, 0.62).add(stepBl(noise('z', w.mul(vec2(3, 24)), 1), 0.52, 0.64))).mul(
          stepBl(n1, 0.15, 0.42),
        )
        c.assign(
          mix(
            vec3(0.12, 0.087, 0.057).mul(n1.mul(0.6).add(0.65)).mul(n2.mul(0.8).add(0.6)),
            mix(vec3(0.19, 0.105, 0.048), vec3(0.36, 0.225, 0.11), n2),
            litter.mul(0.7),
          ),
        )
        c.assign(mix(c, vec3(0.055, 0.075, 0.025), stepBl(noise('z', w, 2.6), 0.6, 0.7).mul(0.5)))
        rough.assign(0.95)
        metal.assign(0)
      })
      .ElseIf(is(PLAIN.roof3), () => {
        // 남포의 옥상: 0 우레탄, 1 맨콘크리트, 2 골이 진 금속판
        const k = at.par.x.mul(3)
        const metalRoof = select(k.greaterThan(1.5), float(1), float(0)).toVar()
        const n0 = noise('x', w, 0.16)
        const q = vec2(w.x.mul(0.966).sub(w.y.mul(0.257)), w.x.mul(0.257).add(w.y.mul(0.966)))
        const pool = stepBl(n0, 0.56, 0.62)
        const peel = stepBl(n1.mul(0.55).add(n0.mul(0.55)), 0.6, 0.68)
          .mul(at.par.z)
          .mul(select(k.greaterThan(0.5), float(0), float(1)))
        const flat = mix(c.mul(n1.mul(0.36).add(0.8)).mul(f.mul(0.14).add(0.93)), vec3(0.3, 0.285, 0.255), peel).mul(pool.mul(0.34).oneMinus())
        const px = max(gx.length(), gy.length())
        const rib = mix(float(0.5), abs(fract(q.x.div(0.16)).sub(0.5)).mul(2), smoothstep(0.02, 0.07, px).oneMinus())
        const run = noise('z', vec2(q.x.mul(6), q.y.mul(0.35)), 1)
        const sheet = c.mul(run.mul(0.4).add(0.74)).mul(rib.mul(0.3).add(0.8))
        const rust = stepBl(run.mul(0.6).add(n1.mul(0.5)), 0.62, 0.74).mul(at.par.z)
        c.assign(mix(flat, mix(sheet, vec3(0.17, 0.075, 0.035), rust.mul(0.75)), metalRoof))
        rough.assign(mix(mix(float(0.74), float(0.32), pool), float(0.48), metalRoof))
        metal.assign(metalRoof.mul(0.12))
      })
      .Else(() => {
        c.mulAssign(
          va
            .mul(0.5)
            .oneMinus()
            .add(va.mul(n1))
            .mul(va.mul(0.25).oneMinus().add(va.mul(0.5).mul(f))),
        )
        rough.assign(saturate(at.par.x.add(n1.sub(0.5).mul(va).mul(0.5))))
        If(is(PLAIN.spandrel).or(is(PLAIN.spandrel2)), () => {
          metal.assign(0)
          f0.assign(2.6)
        })
      })
    return c
  })().toVar('zPlainColor')
  m.colorNode = color
  m.roughnessNode = rough
  m.metalnessNode = metal
  m.specularColorNode = vec3(f0)
  const fr = wallFrame(normalWorldGeometry)
  m.normalNode = tiltNormal(normalWorldGeometry, fr.t, fr.b, slope)
  let glow = at.color.mul(decodeNits(at.par.w))
  // 가게 안의 탁자와 의자는 하늘이 아니라 방의 등을 받는다. 창 가림은 창에 붙어 있어 거의 받지 않는다
  if (light.lit)
    glow = glow.add(
      color
        .mul(nits(60))
        .mul(smoothstep(0.35, 0.9, at.raw.w))
        .mul(select(is(PLAIN.cover).or(is(PLAIN.inner)), float(0), float(1))),
    )
  light.apply(m, color, { emissive: glow, indoor: at.raw.w, gloss })
  // 층 사이의 띠(스팬드럴)도 유리다. 해가 바로 비치면 번짐(bloom)이 거리를 금빛으로 덮으므로 창과 같은 상한을 둔다
  m.outputNode = vec4(select(is(PLAIN.spandrel).or(is(PLAIN.spandrel2)), output.rgb.min(glint()), output.rgb), output.a)
  return m
}

const step01 = (x: import('../../../shared/tsl/tsl').N) => select(x.greaterThan(0.16), float(1), float(0))
