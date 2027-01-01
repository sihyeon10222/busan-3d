import {
  ClampToEdgeWrapping,
  Data3DTexture,
  LinearFilter,
  NoColorSpace,
  NodeMaterial,
  QuadMesh,
  RedFormat,
  RenderTarget,
  RepeatWrapping,
  UnsignedByteType,
  Vector2,
  Vector3,
  type WebGPURenderer,
} from 'three/webgpu'
import { Break, Loop } from 'three/tsl'
import type { Pixels } from '../../../shared/lib/loader'
import {
  Fn,
  If,
  abs,
  atan,
  cameraPosition,
  cos,
  dot,
  exp,
  float,
  fract,
  max,
  min,
  mix,
  normalize,
  pow,
  screenCoordinate,
  sin,
  smoothstep,
  texture,
  texture3D,
  uniform,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { CITY_SIZE, cloudField, maps, world } from '../../../shared/tsl/world'
import { CLOUD, OUTSKIRTS, SLICES, cloudPassed, rowOf, wrapped } from './cloud-look'

const { base: BASE, thick: THICK } = CLOUD
/** 부피 잡음 한 판의 변(m). 밀도장 한 판(18km)을 나누어떨어뜨려야 바람이 한 바퀴 돌 때 튀지 않는다 */
const PUFF_TILE = 1800
/**
 * 겉에서 속까지 짙어지는 폭(밀도장의 두께를 1로 본 값)과 구름 속의 소광 계수(1/m).
 * 폭이 좁고(0.16) 소광이 크면(0.05) 몇십 m 안에서 불투명해져 가장자리를 오려 낸 솜 조각이 되고, 해를 등진 속은 회색이고 테두리만 빛난다.
 * 사진의 뭉게구름은 가장자리 100~200m가 비치며 풀린다
 */
const SOFT = { edge: 0.72, extinction: 0.023 }
/** 해 쪽으로 더듬는 자리(m)와 그 사이의 길이 */
const TOWARD_SUN = [25, 75, 165, 320, 580]
/** 이만큼 간 구름까지 걷는다(m). 그 너머는 공기에 다 묻힌다 */
const FARTHEST = 80000
/** 부피 잡음이 겉을 밀고 당기는 폭(밀도장의 두께를 1로 본 값) */
const BULGE = 1.15
/** 밀도장이 1m에 가장 크게 바뀌는 정도(cloud.webp에서 잰 99%의 값) */
const FIELD_SLOPE = 0.0016

const saturated = (v: N): N => v.clamp(0, 1)

/** 펼친 그림(층을 16x8로 놓은 회색)을 부피 그림으로 */
const volume = (p: Pixels) => {
  const n = p.width / 16
  const out = new Uint8Array(n * n * n)
  for (let z = 0; z < n; z++) {
    const ox = (z % 16) * n
    const oy = Math.floor(z / 16) * n
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out[(z * n + y) * n + x] = p.pixels[((oy + y) * p.width + ox + x) * 4]
  }
  const t = new Data3DTexture(out, n, n, n)
  t.format = RedFormat
  t.type = UnsignedByteType
  t.colorSpace = NoColorSpace
  t.minFilter = t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}

/** 돔 한 장: 그림과, 그것을 그린 순간의 눈의 자리·바람·해·덮는 비율 */
const sheet = (width: number) => {
  const target = new RenderTarget(width, width / 8, { depthBuffer: false })
  const t = target.texture
  t.wrapS = RepeatWrapping
  t.wrapT = ClampToEdgeWrapping
  t.minFilter = t.magFilter = LinearFilter
  t.generateMipmaps = false
  return {
    target,
    map: texture(t),
    eye: uniform(new Vector3()),
    shift: uniform(new Vector2()),
    drift: new Vector2(),
    sun: new Vector3(0, 1, 0),
    cover: 0,
    /** 읽은 밀도장(처음에는 작은 판이 걸려 있다가 본래 그림으로 바뀐다). 아직 그리지 않았으면 -1 */
    field: -1,
  }
}
type Sheet = ReturnType<typeof sheet>

/** 이만큼(m) 떨어진 자리에서 그린 장은 옮겨 읽어도 맞지 않는다. 서서히 넘기지 않고 몰아 그려 바로 바꾼다 */
const LOST = 400

/**
 * 뭉게구름을 부피로 걸어 그린 하늘의 반구. 화면마다 걷지 않고 눈 둘레의 온 방향을 그림 한 장에 담아 여러 프레임에 나눠 그린다.
 * 눈이나 바람이 조금 움직인 것은 구름 높이의 평면으로 옮겨 읽어 맞추고, 많이 움직였을 때만 새로 그린다.
 * 그래서 화면 크기나 하늘의 넓이와 상관없이 드는 값이 같고, 고개를 돌려도 잔상이 없다.
 * 두 장을 반씩 겹쳐 보인다. 걸음을 반 칸 어긋나게 그려 두어 낱장에 남는 점무늬가 서로 지워진다. 새로 그릴 장은 먼저 옅어져 빠진다.
 * 밀도장은 구름 그림자(world.ts의 cloudShade)와 같은 장, 같은 문턱을 읽어 해를 가린 구름의 그늘이 그 자리에 진다.
 *
 * 그림의 채널(알파를 곱해 둔 값): R = 해를 받아 흩은 빛 / 2, G = 하늘빛을 받은 정도, A = 가린 정도.
 */
export class CloudDome {
  private sheets: [Sheet, Sheet]
  private quad: QuadMesh
  /** 그리는 중인 장과 다음 띠. 쉬는 중이면 띠가 -1 */
  private drawing = 0
  private slice = -1
  private rush = false
  /** 지금 그리는 장의 값. 여러 프레임에 걸쳐 그리므로 시작한 순간의 값으로 묶어 둔다 */
  private at = {
    eye: uniform(new Vector3()),
    sun: uniform(new Vector3(0, 1, 0)),
    cover: uniform(0.1),
    tall: uniform(THICK),
    drift: uniform(new Vector2()),
    seed: uniform(0),
  }
  /** 둘째 장의 몫(0~1) */
  private share = uniform(0)
  /** 화면에서 값을 찾을 때 바꿔 보는 값. 바꾼 뒤 redraw()를 부른다 */
  readonly tune = {
    edge: uniform(SOFT.edge),
    extinction: uniform(SOFT.extinction),
    /** 도시 밖의 하늘이 구름으로 덮이는 비율(도시 위의 몇 배인가) */
    outskirts: uniform(OUTSKIRTS.more),
  }
  /** 구름을 보일지(카메라가 구름 가까이 오르면 0으로 준다) */
  private on = uniform(0)

  constructor(
    private renderer: WebGPURenderer,
    puffs: Pixels,
    private width: number,
  ) {
    this.sheets = [sheet(width), sheet(width)]
    const m = new NodeMaterial()
    m.fragmentNode = this.march(volume(puffs), width >= 8192 ? 180 : width >= 4096 ? 130 : 96)
    this.quad = new QuadMesh(m)
  }

  /** 매 프레임, 장면을 그리기 전에. eye는 카메라의 자리 */
  update(eye: Vector3) {
    const cover = world.cloud.cover.value
    const seen = this.sheets.some((s) => s.field >= 0)
    this.on.value = seen && cover > 0 ? 1 - cloudPassed(eye.y) : 0
    if (cover <= 0 || eye.y > BASE - 20) return
    if (this.slice < 0) {
      const stale = this.sheets.map((s) => this.staleness(s, eye))
      const pick = stale[0] >= stale[1] ? 0 : 1
      const other = 1 - pick
      if (stale[pick] >= 1) {
        // 남은 한 장도 쓸 수 없으면 옅어지기를 기다릴 까닭이 없다
        this.rush = this.sheets[other].field < 0 || this.sheets[other].eye.value.distanceTo(eye) > LOST
        this.slide(other)
        if (this.rush || this.share.value === other) this.begin(pick, eye)
      } else this.slide(0.5)
    } else if (this.at.eye.value.distanceTo(eye) > LOST) this.begin(this.drawing, eye)
    for (let k = this.rush ? 12 : 1; k > 0 && this.slice >= 0; k--) this.draw()
    const drift = world.cloud.drift.value
    for (const s of this.sheets) s.shift.value.set(wrapped(drift.x - s.drift.x) * CITY_SIZE, wrapped(drift.y - s.drift.y) * CITY_SIZE)
  }

  /** 두 장을 모두 다시 그리게 한다 */
  redraw() {
    for (const s of this.sheets) s.field = -1
  }

  private slide(to: number) {
    const gap = to - this.share.value
    this.share.value = Math.abs(gap) < 1 / 30 ? to : this.share.value + Math.sign(gap) / 30
  }

  /** 다시 그려야 하는 정도. 1부터 새로 그린다 */
  private staleness(s: Sheet, eye: Vector3) {
    if (s.field < 0) return 1e9
    const { drift, cover } = world.cloud
    const blown = Math.hypot(wrapped(drift.value.x - s.drift.x), wrapped(drift.value.y - s.drift.y)) * CITY_SIZE
    const turned = Math.acos(Math.min(1, s.sun.dot(world.sunDir.value)))
    return Math.max(
      s.eye.value.distanceTo(eye) / 50,
      blown / 60,
      turned / 0.004,
      Math.abs(cover.value - s.cover) / 0.002,
      s.field === (maps.rooftop.value.id as number) ? 0 : 2,
    )
  }

  private begin(k: number, eye: Vector3) {
    const { at } = this
    at.eye.value.copy(eye)
    at.sun.value.copy(world.sunDir.value)
    at.cover.value = world.cloud.cover.value
    // 덮는 비율이 작으면 구름의 바닥이 좁다. 두께도 줄여야 낮고 넓은 조각구름이 된다. 그대로 두면 떠 있는 바위 기둥처럼 선다
    at.tall.value = THICK * Math.min(1, Math.max(0.45, Math.sqrt((at.cover.value * this.tune.outskirts.value) / 0.075)))
    at.drift.value.copy(world.cloud.drift.value)
    at.seed.value = k / 2
    this.sheets[k].field = -1
    this.drawing = k
    this.slice = 0
  }

  /** 세로 띠 하나를 그린다. 마지막 띠까지 그리면 그 장을 쓸 수 있다 */
  private draw() {
    const s = this.sheets[this.drawing]
    const { renderer, at } = this
    const wide = this.width / SLICES
    const before = renderer.getRenderTarget()
    const clear = renderer.autoClear
    s.target.scissorTest = true
    s.target.scissor.set(this.slice * wide, 0, wide, this.width / 8)
    renderer.autoClear = false
    renderer.setRenderTarget(s.target)
    this.quad.render(renderer)
    renderer.setRenderTarget(before)
    renderer.autoClear = clear
    if (++this.slice < SLICES) return
    this.slice = -1
    s.eye.value.copy(at.eye.value)
    s.drift.copy(at.drift.value)
    s.sun.copy(at.sun.value)
    s.cover = at.cover.value
    s.field = maps.rooftop.value.id as number
    if (this.rush) this.share.value = this.drawing
    this.rush = false
  }

  /** 하늘 셰이더가 부른다. d = 보는 방향. 돌려주는 값은 (해를 받은 빛, 하늘빛, 0, 가린 정도), 알파를 곱해 둔 것 */
  read(d: N): N {
    const y = d.y.max(0.003)
    const reach = float(world.cloud.height).add(60).sub(cameraPosition.y).max(1).div(y)
    const p = cameraPosition.add(d.mul(reach))
    const from = (s: Sheet): N => {
      const q = normalize(p.sub(s.eye).add(vec3(s.shift.x, 0, s.shift.y)))
      const u = atan(q.z, q.x)
        .div(2 * Math.PI)
        .add(0.5)
      return s.map.sample(vec2(u, rowOf(q.y))).level(0)
    }
    return Fn(() => {
      const out = vec4(0).toVar()
      If(this.on.greaterThan(0).and(d.y.greaterThan(0.004)), () => {
        out.assign(mix(from(this.sheets[0]), from(this.sheets[1]), this.share).mul(this.on))
      })
      return out
    })()
  }

  private march(puffs: Data3DTexture, steps: number): N {
    const { at } = this
    const noise = texture3D(puffs)
    // 바람에 흘러간 만큼 밀도장과 부피 잡음을 함께 옮긴다
    const blown = (xz: N): N => xz.add(at.drift.mul(CITY_SIZE))
    const plan = (xz: N): N => cloudField(xz.div(CITY_SIZE).add(0.5))
    /** 도시 밖으로 나간 정도. 도시 위의 구름은 그늘과 짝이 맞아야 하므로 도시 안의 덮는 비율은 건드리지 않는다 */
    const outward = (xz: N): N => smoothstep(OUTSKIRTS.from, OUTSKIRTS.to, xz.length())
    const coverAt = (away: N): N => at.cover.mul(mix(float(1), this.tune.outskirts, away)).min(OUTSKIRTS.most)
    const tallAt = (away: N): N => at.tall.mul(mix(float(OUTSKIRTS.low), float(1), away))
    /** 그 기둥의 구름이 솟는 정도(문턱에서 0, 가장 큰 구름의 한가운데에서 1) */
    const heap = Fn(([xz, cover]: N[]) => {
      const q = blown(xz).toVar()
      const n = plan(q).toVar()
      // 판은 18km마다 되풀이된다. 도시 밖의 먼 하늘에서는 돌려 읽은 판과 큰 물결로 같은 무리가 줄지어 서지 않게 한다
      const out = smoothstep(12000, 17000, xz.length()).toVar()
      If(out.greaterThan(0), () => {
        const turned = vec2(q.x.mul(0.829).sub(q.y.mul(0.559)), q.x.mul(0.559).add(q.y.mul(0.829))).mul(0.87)
        const sway = sin(xz.x.div(9100).add(1.3))
          .mul(cos(xz.y.div(7300).add(0.7)))
          .add(sin(xz.x.add(xz.y.mul(0.6)).div(13700).add(2.1)))
          .mul(0.3)
          .sub(0.15)
        n.assign(mix(n, plan(turned), out).add(sway.mul(cover).mul(out)))
      })
      return n.sub(cover.oneMinus()).div(cover)
    })
    /** 밀도(0~1)와 겉까지의 어림 거리. fine이 아니면 큰 덩어리만 읽는다(해 쪽으로 더듬을 때) */
    const density = (p: N, m: N, tall: N, fine: boolean): N => {
      const f = p.y.sub(BASE).div(tall).toVar()
      const q = vec3(blown(p.xz), p.y).div(PUFF_TILE)
      // 위로 갈수록 잡음을 눌러 읽어 봉우리가 위로 부푼다
      const coarse = noise.sample(q.xzy).level(0).r
      const w = fine ? coarse.mul(0.76).add(noise.sample(q.xzy.mul(4).add(0.37)).level(0).r.mul(0.24)) : coarse
      // 얇은 가장자리까지 크게 깎으면 가는 기둥과 부스러기가 선다. 속이 찬 곳일수록 크게 부풀린다
      const carve = w
        .sub(0.52)
        .mul(mix(float(BULGE * 0.6), float(BULGE), saturated(f.mul(2.2))))
        .mul(mix(float(0.7), float(1), saturated(m.mul(2.2).add(0.2))))
      const body = m.sub(rise(f)).add(carve)
      // 밑면은 이슬점 높이에서 고르게 잘린다. 조금만 울퉁불퉁하게 둔다
      const floor = smoothstep(0, 0.07, f.add(w.sub(0.5).mul(0.07)))
      return smoothstep(0, this.tune.edge, body).mul(floor)
    }
    /** 높이에 따라 구름이 좁아지는 정도. 밑면 바로 위도 조금 좁다. 옆이 곧게 서고 밑 모서리가 각지면 층층이 자른 케이크처럼 보인다 */
    const rise = (f: N): N => f.max(0).pow(1.1).mul(1.15).add(float(0.24).sub(f).max(0).mul(1.9))
    const hg = (c: N, g: number): N => float(1 - g * g).div(pow(float(1 + g * g).sub(c.mul(2 * g)), 1.5))

    return Fn(() => {
      const size = vec2(this.width, this.width / 8)
      const uvw = screenCoordinate.xy.div(size).toVar()
      const el = pow(uvw.y, CLOUD.rows).mul(Math.PI / 2)
      const az = uvw.x.sub(0.5).mul(2 * Math.PI)
      const d = vec3(cos(az).mul(cos(el)), sin(el), sin(az).mul(cos(el))).toVar()
      const y = d.y.max(1e-3)
      const enter = float(BASE).sub(at.eye.y).div(y).toVar()
      const leave = float(BASE).add(at.tall).sub(at.eye.y).div(y).min(FARTHEST).toVar()
      const through = float(1).toVar()
      const sunlit = float(0).toVar()
      const skylit = float(0).toVar()
      const depth = float(0).toVar()
      If(enter.lessThan(FARTHEST * 0.9), () => {
        const c = dot(d, at.sun)
        // 해 쪽에서는 얇은 가장자리가 빛나고, 등지면 고르게 희다. 겹겹이 흩은 빛은 방향을 잊는다
        const phase = (k: number): N => mix(hg(c, 0.62 * k), hg(c, -0.2 * k), 0.5).min(3.2)
        const phases = [phase(1), phase(0.5), phase(0.25)]
        const jitter = fract(
          fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))
            .mul(52.9829189)
            .add(at.seed),
        ).toVar()
        const t = enter.toVar()
        // 멀수록 한 칸이 넓은 곳을 덮으므로 걸음도 넓힌다
        const pace = (): N => max(float(16), t.mul(0.0017))
        const stride = pace().toVar()
        t.addAssign(stride.mul(jitter))
        Loop({ start: 0, end: steps, type: 'int', condition: '<' }, () => {
          If(t.greaterThan(leave).or(through.lessThan(0.015)), () => {
            Break()
          })
          const p = vec3(at.eye).add(d.mul(t)).toVar()
          const away = outward(p.xz).toVar()
          const cover = coverAt(away).toVar()
          const tall = tallAt(away).toVar()
          const m = heap(p.xz, cover).toVar()
          const f = p.y.sub(BASE).div(tall)
          // 구름 겉에서 얼마나 먼가(밀도장의 단위). 잡음이 부풀릴 수 있는 만큼은 빼 둔다
          const gap = rise(f)
            .sub(m)
            .sub(BULGE * 0.5)
            .toVar()
          If(gap.greaterThan(0), () => {
            // 이만큼 가는 동안 겉까지의 거리가 줄어들 수 있는 가장 빠른 정도로 나눈다. 더 크게 뛰면 구름 속 깊은 곳에 내려앉아 검은 구멍이 난다
            const steepest = d.y.mul(1.9).div(tall).add(float(FIELD_SLOPE).div(cover))
            t.addAssign(max(stride, gap.div(steepest)).min(2400))
          }).Else(() => {
            const rho = density(p, m, tall, true).toVar()
            If(rho.greaterThan(0.004), () => {
              const thick = float(0).toVar()
              TOWARD_SUN.forEach((s, i) => {
                // 더듬는 자리를 화소마다 흔든다. 고정하면 구름 속에 계단 같은 줄이 선다
                const q = p.add(vec3(at.sun).mul(jitter.mul(0.16).add(0.92).mul(s)))
                const inside = density(q, heap(q.xz, cover), tall, false).mul(smoothstep(tall.mul(1.1), tall, q.y.sub(BASE)))
                thick.addAssign(inside.mul(s - (i ? TOWARD_SUN[i - 1] : 0)))
              })
              const tau = thick.mul(this.tune.extinction)
              const lit = exp(tau.negate())
                .mul(phases[0])
                .add(exp(tau.mul(-0.3)).mul(0.6).mul(phases[1]))
                .add(exp(tau.mul(-0.07)).mul(0.45).mul(phases[2]))
                .div(2.05)
                // 볕 든 땅과 바다가 되비춰 밑면이 새까매지지 않는다
                .add(0.075)
              // 밑면은 하늘을 등지고 땅만 본다. 위로 솟은 봉우리는 온 하늘을 본다
              const open = mix(float(0.55), float(1), smoothstep(0.02, 0.7, f)).mul(mix(float(1), float(0.78), rho))
              const seen = exp(rho.mul(stride).mul(this.tune.extinction).negate()).oneMinus().mul(through)
              sunlit.addAssign(seen.mul(lit))
              skylit.addAssign(seen.mul(open))
              depth.addAssign(seen.mul(t))
              through.subAssign(seen)
            })
            t.addAssign(stride)
          })
          stride.assign(pace())
        })
      })
      const cover = through.oneMinus().toVar()
      // 덜 걸은 끝의 얇은 막을 지운다
      const solid = smoothstep(0.01, 0.985, cover)
      const near = exp(depth.div(cover.max(1e-3)).div(-CLOUD.reach)).mul(smoothstep(0.004, 0.03, d.y))
      const k = solid.div(cover.max(1e-3)).mul(near)
      return vec4(min(sunlit.mul(k).mul(0.5), 1), abs(skylit.mul(k)), 0, solid.mul(near))
    })()
  }
}
