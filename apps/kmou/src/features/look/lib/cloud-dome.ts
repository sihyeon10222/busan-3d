import {
  Color,
  HalfFloatType,
  LinearFilter,
  NodeMaterial,
  QuadMesh,
  RGBAFormat,
  RenderTarget,
  RendererUtils,
  RepeatWrapping,
  Vector2,
  Vector3,
  Vector4,
  type Data3DTexture,
  type WebGPURenderer,
} from 'three/webgpu'
import { hash3 } from '../../../shared/tsl/math'
import { cloud, cloudAmount, coverThreshold } from '../../../shared/tsl/clouds'
import {
  Break,
  Fn,
  If,
  Loop,
  asin,
  atan,
  bool,
  cos,
  dot,
  exp,
  float,
  max,
  mix,
  normalize,
  saturate,
  screenCoordinate,
  select,
  sin,
  smoothstep,
  sqrt,
  texture,
  texture3D,
  uint,
  uniform,
  uv,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { CLOUDS, WIND } from './cloud-looks'
import { createCloudNoise } from './cloud-noise'
import type { TimeKey } from './sky'

export interface CloudQuality {
  /** 하늘 그림의 크기. 가로 = 한 바퀴, 세로 = 지평선에서 천정까지 */
  width: number
  height: number
  /** 결 그림의 한 변 */
  noise: number
  /** 시선 하나의 걸음 수의 상한과, 화소마다 겹쳐 재는 횟수 */
  steps: number
  passes: number
  /** 한 프레임에 그리는 화소 수(평소, 시간대를 바꿀 때) */
  calm: number
  rush: number
}

const EARTH = 6371000
/** 높은 구름의 밑(m) */
const HIGH = 3400
/** 하늘 그림을 지금 자리로 옮겨 읽을 때 구름이 떠 있다고 보는 높이(m) */
const AT = 1900
/** 높은 바람은 그만큼 빠르다. 그러면 낮은 구름과 같은 각으로 흘러, 옛 그림을 옮겨 읽어도 두 층이 함께 맞는다 */
const ALOFT = (HIGH + 200) / AT
/** 구름이 공기에 묻히는 거리(m) */
const REACH = 30000
/** 새 그림으로 넘어가는 시간과 그림을 새로 그리는 사이(초) */
const FADE = 5
const REST = 9
/** 카메라가 이보다 높으면(m) 낮은 구름을 이 그림에서 거두고 cloud-deck.ts에 넘긴다. 그림은 아래에서 올려다본 것이라 구름 속이나 위에서는 맞지 않는다 */
export const CEILING = [1150, 1340] as const
/** 그림을 그린 자리에서 이만큼(m) 멀어지면 새로 그리기 시작하고, 뒤의 값에 이르면 가장 빨리 그린다. 비켜 읽는 어림은 구름의 높이에 견주어 조금 옮겼을 때만 맞다 */
const STRAY = [120, 700] as const

/** 한 프레임에 이보다 멀리(m) 옮겼으면 날아간 것이 아니라 건너뛴 것이다(층 고르기, 둘러보기의 시작) */
const JUMP = 250

/** 높이 h만큼 위의 층까지 시선의 거리. 큰 수끼리 빼지 않는 꼴이라 단정도에서도 낮은 고도가 흔들리지 않는다 */
const reach = (rise: N, s: N): N => rise.mul(2).div(s.add(sqrt(s.mul(s).add(rise.mul(2 / EARTH)))))

/** 한쪽으로 쏠린 산란 */
const lobe = (c: N, g: number): N =>
  float((1 - g * g) / (4 * Math.PI)).div(
    float(1 + g * g)
      .sub(c.mul(2 * g))
      .pow(1.5),
  )

/** 하늘 그림 한 장과 그것을 그린 때의 사정 */
interface Slot {
  target: RenderTarget
  map: N
  /** 그림을 그린 자리(동, 높이, 남)와 그때까지 흘러간 거리 */
  origin: ReturnType<typeof uniform>
  drift: ReturnType<typeof uniform>
  sun: ReturnType<typeof uniform>
  fill: ReturnType<typeof uniform>
  /** 비켜 읽을 때 구름이 떠 있다고 보는 높이(m) */
  at: ReturnType<typeof uniform>
  /** 낮은 구름이 담겼으면 1. 구름 위에서 그린 그림에는 높은 구름만 담는다 */
  low: ReturnType<typeof uniform>
  time: TimeKey
}

/**
 * 하늘을 도는 구름. 시선을 따라 두께와 그늘을 셈하는 일을 화면이 아니라 하늘 그림(가로 한 바퀴 x 지평선~천정)에 해 둔다.
 * 구름은 천천히 바뀌므로 한 장을 몇 초에 나눠 그리고, 그사이에는 흘러간 만큼과 카메라가 옮긴 만큼 비켜 읽는다.
 * 화면 해상도와 상관없이 비용이 고르고, 잎과 건물의 가장자리에 테가 생기지 않고, 바다와 유리가 같은 그림을 비춘다.
 * 화소 = (햇빛이 흩어진 양, 하늘빛이 흩어진 양, 구름까지의 거리(km), 가린 정도). 빛의 색은 읽을 때 곱한다.
 */
export class CloudDome {
  private slots: [Slot, Slot]
  /** 두 그림의 몫. 시간대를 섞는 동안에는 look-controller가 정한다 */
  readonly weights = uniform(new Vector2(1, 0))
  /** 지금 보는 자리 */
  readonly eye = uniform(new Vector3())
  private quad: QuadMesh
  private noise: Data3DTexture
  private view = {
    origin: uniform(new Vector3()),
    drift: uniform(new Vector2()),
    /** 그리고 있는 시간대의 구름. 땅의 그늘(cloud)은 이 그림이 다 그려진 뒤에 바뀐다 */
    from: uniform(2),
    tall: uniform(1200),
    /** 걷기 시작하는 높이(m). 낮은 구름을 담지 않으면 높은 구름의 밑이다 */
    start: uniform(1350),
    /** 높은 구름의 자리를 낮은 구름의 좌표에서 얻는 차이 */
    aloft: uniform(new Vector2()),
    high: uniform(0),
    stretch: uniform(1),
    depth: uniform(300),
    low: uniform(1),
    dir: uniform(new Vector3(0, 1, 0)),
  }
  /** 바람만으로 흘러간 거리(m). 시간대마다의 처음 자리는 빼고 센다 */
  private flow = uniform(new Vector2())
  /** 흐른 시간(초). 화면을 견줄 때 손으로 정할 수 있다 */
  time = 0
  /** 지금 보이는 그림의 번호 */
  private front: 0 | 1 = 0
  private row = -1
  private age = REST
  private mix = 1
  /** 땅의 그늘이 드리운 정도(0~1) */
  private cast = 0
  private lit: Record<TimeKey, { dir: Vector3; sun: Color; fill: Color }>
  private state = {}

  constructor(
    private renderer: WebGPURenderer,
    private q: CloudQuality,
    lit: CloudDome['lit'],
  ) {
    this.lit = lit
    this.noise = createCloudNoise(renderer, q.noise)
    const slot = (): Slot => {
      const target = new RenderTarget(q.width, q.height, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, generateMipmaps: false })
      const t = target.texture
      t.name = 'cloud-dome'
      t.minFilter = t.magFilter = LinearFilter
      t.wrapS = RepeatWrapping
      return {
        target,
        map: texture(t),
        origin: uniform(new Vector3()),
        drift: uniform(new Vector2()),
        sun: uniform(new Color()),
        fill: uniform(new Color()),
        at: uniform(AT),
        low: uniform(1),
        time: 'noon',
      }
    }
    this.slots = [slot(), slot()]
    const m = new NodeMaterial()
    m.name = 'cloud-dome'
    m.fragmentNode = this.march()
    this.quad = new QuadMesh(m)
  }

  /** 자리 p(동, 높이, 남. 바람을 따라 움직이는 좌표)와 땅에서의 높이 h의 짙기(1/m). fine이면 잔결까지(잔결은 깎기만 하므로 없이 잰 값이 0이면 정말 비어 있다) */
  private density(p: N, h: N, fine: N, v: { from: N; tall: N; high: N; aloft: N; stretch: N; depth: N } = this.view): N {
    const grain = (q: N): N => texture3D(this.noise, q.fract()).level(0)
    return Fn(() => {
      const out = float(0).toVar()
      // 낮은 뭉게구름
      const k = h.sub(cloud.base).div(v.tall).toVar()
      If(k.greaterThan(0).and(k.lessThan(1)), () => {
        // 위로 갈수록 바람에 밀려 조금 기운다
        const lean = p.xz.add(vec2(-160, 70).mul(k)).toVar()
        const amount = cloudAmount(maps.noise, lean, v.from).toVar()
        If(amount.greaterThan(0.001), () => {
          // 두꺼운 곳일수록 높이 솟는다. 밑은 한 높이에서 평평하게 잘린다
          const top = mix(float(0.16), float(1), smoothstep(0, 0.95, amount))
          const body = smoothstep(0, 0.055, k)
            .mul(smoothstep(top.mul(0.35), top, k).oneMinus())
            .mul(smoothstep(0, 0.24, amount))
          const a = grain(vec3(lean.x, h, lean.y).div(2350)).toVar()
          const lumps = a.r.mul(0.72).add(a.g.mul(0.28))
          const need = body.mul(0.9).oneMinus()
          const d = saturate(lumps.sub(need).div(max(need.oneMinus(), 0.05))).toVar()
          If(d.greaterThan(0).and(fine), () => {
            const b = grain(vec3(lean.x, h, lean.y).div(610).add(0.37))
            const c = grain(vec3(lean.x, h, lean.y).div(170).add(0.11))
            // 밑은 실처럼 풀리고 위는 둥글게 부푼다
            const e = grain(vec3(lean.x, h, lean.y).div(63).add(0.71))
            const puffs = b.g.mul(0.54).add(c.g.mul(0.3)).add(e.b.mul(0.16))
            const bite = mix(puffs, puffs.oneMinus(), smoothstep(0.03, 0.22, k)).mul(0.62)
            d.assign(saturate(d.sub(bite.mul(d.oneMinus())).div(bite.mul(d.oneMinus()).oneMinus().max(0.05))))
          })
          out.addAssign(smoothstep(0, 0.22, d).mul(k.mul(0.5).add(0.6)).mul(0.055))
        })
      })
      // 높은 구름: 바람을 따라 늘어난 띠와 잔 덩어리
      const t = h.sub(HIGH).div(v.depth).toVar()
      If(t.greaterThan(0).and(t.lessThan(1)).and(v.high.greaterThan(0)), () => {
        const a = 0.42
        const o = p.xz.add(v.aloft)
        const q = vec2(o.x.mul(Math.cos(a)).add(o.y.mul(Math.sin(a))), o.y.mul(Math.cos(a)).sub(o.x.mul(Math.sin(a)))).toVar()
        const band = vec2(q.x.div(v.stretch), q.y).toVar()
        const wide = maps.noise
          .sample(band.div(27000))
          .level(0)
          .x.mul(0.6)
          .add(maps.noise.sample(band.div(8600).add(0.31)).level(0).z.mul(0.4))
        const amount = smoothstep(v.high.oneMinus().sub(0.5).mul(0.42).add(0.5), v.high.oneMinus().sub(0.5).mul(0.42).add(0.68), wide).toVar()
        If(amount.greaterThan(0.001), () => {
          const g = grain(vec3(band.x.mul(1.4), h, band.y).div(2600)).toVar()
          const lumps = g.g.mul(0.5).add(g.r.mul(0.5)).toVar()
          If(fine, () => {
            lumps.subAssign(
              grain(vec3(band.x.mul(1.7), h, band.y).div(640))
                .b.oneMinus()
                .mul(0.16),
            )
          })
          const hump = t.mul(t.oneMinus()).mul(4)
          const need = amount.mul(0.78).mul(hump.sqrt()).oneMinus()
          out.addAssign(saturate(lumps.sub(need).div(max(need.oneMinus(), 0.05))).mul(0.011))
        })
      })
      return out
    })()
  }

  private march(): N {
    const v = this.view
    const { steps, passes } = this.q
    return Fn(() => {
      const at = uv().toVar()
      const az = at.x.sub(0.5).mul(2 * Math.PI)
      // 지평선 쪽을 촘촘히 담는다(고도의 제곱근)
      const el = at.y.mul(at.y).mul(Math.PI / 2)
      const d = vec3(cos(az).mul(cos(el)), max(sin(el), 1e-4), sin(az).mul(cos(el))).toVar()
      const O = v.origin
      const near = reach(max(v.start.sub(O.y), 30), d.y).toVar()
      const farther = reach(float(HIGH).add(v.depth).sub(O.y), d.y).toVar()
      const lowTop = reach(max(cloud.base.add(v.tall).sub(O.y), 30), d.y).toVar()
      const highBase = reach(max(float(HIGH).sub(O.y), 30), d.y).toVar()
      const sun = normalize(vec3(v.dir)).toVar()
      const c = dot(d, sun).toVar()
      const total = vec4(0).toVar()
      const noise = hash3(uvec3(uint(screenCoordinate.x), uint(screenCoordinate.y), uint(7))).x.toVar()
      const heightAt = (t: N): N =>
        O.y.add(t.mul(d.y)).add(
          t
            .mul(t)
            .mul(d.y.mul(d.y).oneMinus())
            .div(2 * EARTH),
        )
      const placeAt = (t: N, h: N): N => vec3(O.x.add(d.x.mul(t)).sub(v.drift.x), h, O.z.add(d.z.mul(t)).sub(v.drift.y))
      Loop(passes, ({ i }: { i: N }) => {
        const T = float(1).toVar()
        const glow = vec2(0).toVar()
        const seen = float(0).toVar()
        const seenWeight = float(1e-4).toVar()
        const start = noise.add(float(i).mul(0.618034)).fract().toVar()
        const t = near.add(start.mul(near.div(9000).add(1).mul(130))).toVar()
        // 빈 곳은 성큼 걷다가 구름을 만나면 한 걸음 물러나 잔걸음으로 바꾼다. 한 가지 걸음으로는 지평선 쪽 구름이 층층이 썰려 보인다
        const quiet = float(9).toVar()
        Loop(steps, () => {
          If(t.greaterThan(farther).or(T.lessThan(0.015)).or(t.greaterThan(120000)), () => {
            Break()
          })
          // 두 층 사이의 빈 하늘은 한 번에 건너뛴다
          t.assign(select(t.greaterThan(lowTop).and(t.lessThan(highBase)), highBase.add(start.mul(60)), t))
          const h = heightAt(t).toVar()
          const p = placeAt(t, h).toVar()
          const small = float(36).mul(t.div(9000).add(1)).toVar()
          const wide = small.mul(3.6).toVar()
          const seeking = quiet.greaterThan(5).toVar()
          const s = this.density(p, h, seeking.not()).toVar()
          const met = s.greaterThan(1e-5).toVar()
          const back = seeking.and(met).toVar()
          const dt = select(seeking, wide, small).toVar()
          quiet.assign(select(met, float(0), quiet.add(1)))
          If(back, () => {
            t.subAssign(wide.mul(0.9))
            dt.assign(0)
          })
          If(met.and(back.not()), () => {
            // 해 쪽으로 여섯 걸음. 멀수록 성기게. 걸음의 길이를 조금씩 흔들지 않으면 두꺼운 구름 속에 나이테 같은 층이 진다
            const wobble = noise.mul(7.13).add(t.mul(0.0137)).fract().mul(0.7).add(0.65).toVar()
            let depth: N = float(0)
            for (const [a, len] of [
              [18, 36],
              [60, 60],
              [140, 110],
              [280, 190],
              [520, 320],
              [900, 520],
            ]) {
              const l = p.add(sun.mul(a).mul(wobble))
              depth = depth.add(this.density(l, h.add(sun.y.mul(a).mul(wobble)), bool(a < 100)).mul(len))
            }
            const tau = depth.toVar()
            // 여러 번 부딪힌 빛은 두꺼운 구름도 지난다. 세 겹으로 어림한다(얇아지고, 옅어지고, 고르게 퍼진다)
            let light: N = float(0)
            for (const [w, thin, g] of [
              [1.4, 1, 1],
              [0.95, 0.3, 0.55],
              [0.7, 0.08, 0.2],
            ]) {
              const phase = lobe(c, 0.82 * g)
                .min(1.6)
                .mul(0.42)
                .add(lobe(c, -0.18 * g).mul(0.58))
              light = light.add(exp(tau.mul(-thin)).mul(phase).mul(w))
            }
            const low = h.lessThan(HIGH - 300)
            const k = saturate(h.sub(cloud.base).div(v.tall))
            // 볕을 등지고 보면 얇은 가장자리와 골이 덩어리보다 어둡다(가루 설탕처럼)
            const powder = exp(tau.mul(-1.6).sub(s.mul(70)))
              .mul(0.55)
              .oneMinus()
            const direct = light.mul(mix(powder, float(1), smoothstep(-0.2, 0.75, c))).mul(select(low, v.low, float(1)))
            const ambient = select(low, mix(float(0.42), float(1), smoothstep(0, 0.75, k)), float(0.85)).mul(s.mul(-9).exp().mul(0.35).add(0.65))
            const kept = exp(s.mul(dt).negate()).toVar()
            const gain = T.mul(kept.oneMinus()).toVar()
            glow.addAssign(vec2(direct, ambient).mul(gain))
            seen.addAssign(t.mul(gain))
            seenWeight.addAssign(gain)
            T.mulAssign(kept)
          })
          t.addAssign(dt)
        })
        const a = T.oneMinus().toVar()
        total.addAssign(vec4(glow, seen.div(seenWeight).mul(0.001).mul(a), a))
      })
      const mean = total.div(passes)
      return vec4(mean.xy, mean.z.div(mean.w.max(1e-4)), mean.w)
    })()
  }

  /** 시간대의 빛을 바꾼다(처음 한 번과, 해의 색이 달라졌을 때) */
  private dress(s: Slot, time: TimeKey) {
    s.time = time
    ;(s.sun.value as Color).copy(this.lit[time].sun)
    ;(s.fill.value as Color).copy(this.lit[time].fill)
  }

  private begin(time: TimeKey, eye: Vector3) {
    const back = this.slots[1 - this.front]
    const look = CLOUDS[time]
    this.dress(back, time)
    const above = eye.y > CEILING[0] + 100
    ;(back.origin.value as Vector3).set(eye.x, above ? eye.y : Math.min(eye.y, CEILING[0]), eye.z)
    back.at.value = above ? HIGH + 200 : AT
    back.low.value = above ? 0 : 1
    ;(back.drift.value as Vector2).copy(this.flow.value)
    const v = this.view
    v.origin.value.copy(back.origin.value as Vector3)
    v.from.value = above ? 2 : coverThreshold(look.cover)
    v.tall.value = look.tall
    v.start.value = above ? HIGH : (cloud.base.value as number)
    v.drift.value.set(look.at[0], look.at[1]).add(this.flow.value)
    v.aloft.value.copy(this.flow.value).multiplyScalar(-ALOFT).add(v.drift.value)
    v.high.value = look.high
    v.stretch.value = look.stretch
    v.depth.value = look.depth
    v.low.value = look.low
    v.dir.value.copy(this.lit[time].dir)
    this.row = 0
  }

  /** 그림의 몇 줄을 그린다. 다 그렸으면 true */
  private paint(pixels: number) {
    const { target } = this.slots[1 - this.front]
    const { width, height } = this.q
    const rows = Math.min(height - this.row, Math.max(1, Math.round(pixels / width)))
    const r = this.renderer
    const state = RendererUtils.resetRendererState(r, this.state as never)
    r.autoClear = false
    target.scissorTest = true
    target.scissor.copy(new Vector4(0, this.row, width, rows))
    r.setRenderTarget(target)
    this.quad.render(r)
    RendererUtils.restoreRendererState(r, state)
    this.row += rows
    return this.row >= height
  }

  /** 땅에 지는 그늘. 하늘에 보이는 그림과 같은 시간대의 구름이 드리운다 */
  private weather(dt: number, leaving: boolean) {
    const w = CLOUDS[this.showing]
    this.flow.value.set(WIND[0], WIND[1]).multiplyScalar(this.time)
    cloud.drift.value.set(w.at[0], w.at[1]).add(this.flow.value)
    cloud.from.value = coverThreshold(w.cover)
    cloud.tall.value = w.tall
    // 시간대가 바뀌면 구름의 자리가 통째로 달라진다. 먼저 거두고, 새 하늘이 뜬 뒤에 다시 드리운다
    this.cast = leaving ? Math.max(0, this.cast - dt / 0.3) : Math.min(1, this.cast + dt / 1.5)
    cloud.shade.value = w.shade * this.cast
  }

  /** 기다리지 않고 한 번에 다 그린다(처음 열 때, 화면을 견줄 때). 느린 기기의 장치를 잃지 않게 여러 번에 나눠 보낸다 */
  paintNow(time: TimeKey, eye: Vector3) {
    this.eye.value.copy(eye)
    this.flow.value.set(WIND[0], WIND[1]).multiplyScalar(this.time)
    this.begin(time, eye)
    while (!this.paint(this.q.rush * 2));
    this.show()
    this.mix = 1
    this.weather(2, false)
    this.weights.value.set(this.front ? 0 : 1, this.front ? 1 : 0)
  }

  private show() {
    const was = this.showing
    this.front = (1 - this.front) as 0 | 1
    this.row = -1
    this.age = 0
    // 시간대가 바뀌었으면 섞는 몫은 look-controller가 정한다(share). 여기서도 섞으면 다 바뀐 뒤에 지난 시간대의 하늘이 되살아난다
    this.mix = was === this.showing ? 0 : 1
  }

  /**
   * 매 프레임. next = 이제 보여 줄 시간대. 그 시간대의 그림이 준비되었으면 true. real = 실제로 지난 시간(구름을 멈춰 두어도 그림을 섞고 다시 그리는 일은 이어진다)
   */
  update(dt: number, eye: Vector3, next: TimeKey, real = dt): boolean {
    this.time += dt
    const jumped = this.eye.value.distanceTo(eye) > JUMP
    this.eye.value.copy(eye)
    const ready = this.showing === next
    // 건너뛴 자리에서 묵은 그림을 비켜 읽으면 새 그림이 다 될 때까지(2초쯤) 구름이 비질한 듯 늘어진다. 화면이 어차피 바뀌었으니 한 번에 그린다
    if (jumped && ready) {
      this.paintNow(next, eye)
      return true
    }
    this.weather(real, !ready)
    this.age += real
    const front = this.slots[this.front]
    const o = front.origin.value as Vector3
    const over = eye.y > CEILING[0] + 100
    const away = Math.hypot(o.x - eye.x, o.z - eye.z, (over ? eye.y : Math.min(eye.y, CEILING[0])) - o.y)
    // 구름을 넘어 오르내렸으면 담을 구름이 달라진다
    const wrong = (front.low.value === 0) !== over
    /** 얼마나 서두를지(0~1). 날아가는 동안 묵은 그림을 비켜 읽으면 구름이 비질한 듯 늘어진다 */
    const hurry = wrong ? 1 : Math.min(1, Math.max(0, (away - STRAY[0]) / (STRAY[1] - STRAY[0])))
    this.mix = Math.min(1, this.mix + real / (FADE + (0.5 - FADE) * Math.sqrt(hurry)))
    if (this.row < 0) {
      if (!ready || (this.mix >= 1 && (this.age > REST || hurry > 0.3 || (hurry > 0 && this.age > FADE)))) this.begin(next, eye)
    }
    if (this.row >= 0 && this.slots[1 - this.front].time !== next) this.begin(next, eye)
    const pace = ready ? this.q.calm + (this.q.rush - this.q.calm) * hurry : this.q.rush
    if (this.row >= 0 && (this.mix >= 1 || !ready) && this.paint(pace)) {
      this.show()
      // 새 시간대의 그늘은 여기서부터 드리운다
      if (!ready) this.cast = 0
      this.weather(0, false)
    }
    const k = this.mix * this.mix * (3 - 2 * this.mix)
    this.weights.value.set(this.front ? 1 - k : k, this.front ? k : 1 - k)
    return ready
  }

  /** 지난 시간대에서 새 시간대로 섞는 몫을 정한다 */
  share(from: number, to: number) {
    this.weights.value.set(this.front ? from : to, this.front ? to : from)
  }

  /** 지금 보이는 그림의 시간대 */
  get showing() {
    return this.slots[this.front].time
  }

  /** 두 그림이 저마다 어느 시간대의 것인지 */
  get times(): [TimeKey, TimeKey] {
    return [this.slots[0].time, this.slots[1].time]
  }

  /** 세계 좌표 p에 떠 있는 뭉게구름의 짙기(1/m). 그림에 그린 것과 같은 식이다 */
  puff(p: N, fine: N): N {
    const q = vec3(p.x.sub(cloud.drift.x), p.y, p.z.sub(cloud.drift.y))
    return this.density(q, p.y, fine, { ...this.view, from: cloud.from, tall: cloud.tall, high: float(0) })
  }

  /** 지금 구름에 드는 볕과 하늘빛의 색 */
  light(): { beam: N; fill: N } {
    const w = this.weights
    const blend = (k: 'sun' | 'fill'): N => vec3(this.slots[0][k]).mul(w.x).add(vec3(this.slots[1][k]).mul(w.y))
    return { beam: blend('sun'), fill: blend('fill') }
  }

  /** 방향 d로 보이는 구름: (빛나는 색, 가린 정도)를 그림마다. eye = 보는 자리, clear = 그 방향의 맑은 하늘, air = 지평선 쪽 공기의 색 */
  over(i: 0 | 1, d: N, eye: N, clear: N, air: N): N {
    const s = this.slots[i]
    const level = float(s.at)
    const rise = level.sub(eye.y).max(60)
    // 지금 보는 구름이 그림을 그린 자리에서는 어느 쪽에 있었는지. 바람과 카메라의 움직임이 함께 풀린다
    const p = eye.add(d.mul(reach(rise, d.y.max(1e-4))))
    const moved = vec2(this.flow).sub(vec2(s.drift))
    const o = vec3(s.origin)
    const far = p.sub(eye).xz.length()
    const back = vec3(p.x.sub(moved.x).sub(o.x), 0, p.z.sub(moved.y).sub(o.z))
    // 땅의 굽음까지 넣은 높이를 그대로 쓰면 먼 구름이 어긋나므로, 고도는 거리의 비로 고친다
    const flat = back.xz.length().max(1)
    const e = asin(d.y.clamp(1e-4, 1))
    const slope = d.y.div(max(d.xz.length(), 1e-3)).mul(far.max(1)).div(flat).mul(level.sub(o.y).max(60).div(rise))
    const el = select(d.y.greaterThan(0.004), atan(slope), e)
    const at = vec2(
      atan(back.z, back.x)
        .div(2 * Math.PI)
        .add(0.5),
      sqrt(el.max(0).div(Math.PI / 2)),
    )
    // 화소 넷 사이를 네 번 읽어 걸음을 흩은 잡음을 고른다. 구름은 본디 무르므로 또렷함은 거의 줄지 않는다
    const px = vec2(0.75 / this.q.width, 0.75 / this.q.height)
    const c = [
      [-1, -0.4],
      [0.4, -1],
      [1, 0.4],
      [-0.4, 1],
    ]
      .map(([x, y]) => s.map.sample(at.add(px.mul(vec2(x, y)))).level(0))
      .reduce((a: N, b: N) => a.add(b))
      .div(4)
      .toVar()
    const keep = smoothstep(0.002, 0.03, d.y).mul(smoothstep(CEILING[0], CEILING[1], eye.y).mul(s.low).oneMinus())
    const a = c.a.mul(keep).toVar()
    const share = a.div(c.a.max(1e-4))
    const lit = vec3(s.sun).mul(c.r).add(vec3(s.fill).mul(c.g)).mul(share)
    const thin = exp(c.b.mul(-1000 / REACH)).toVar()
    return vec4(clear.mul(a.oneMinus()).add(mix(air.mul(a), lit, thin)), a)
  }
}
