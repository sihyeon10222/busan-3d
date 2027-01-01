import * as TSL from 'three/tsl'
import { bloom as bloomNode } from 'three/addons/tsl/display/BloomNode.js'
import { ao as aoNode } from 'three/addons/tsl/display/GTAONode.js'
import { gaussianBlur as blurNode } from 'three/addons/tsl/display/GaussianBlurNode.js'
import SSGINode from 'three/addons/tsl/display/SSGINode.js'
import { ssr as ssrNode } from 'three/addons/tsl/display/SSRNode.js'
import { taau as taauNode } from 'three/addons/tsl/display/TAAUNode.js'
import {
  FloatType,
  HalfFloatType,
  Matrix4,
  RGFormat,
  RenderPipeline,
  UnsignedByteType,
  Vector2,
  type PerspectiveCamera,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  Fn,
  dot,
  float,
  fract,
  log2,
  max,
  min,
  mix,
  mrt,
  normalView,
  output,
  pass,
  screenCoordinate,
  screenUV,
  select,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  velocity,
  type N,
} from '../../../shared/tsl/tsl'
import { applyHaze, world } from '../../../shared/tsl/world'
import { BLOOM, FRAME_WEIGHT, GI, LEAP, MOVER, REFLECT, SHARPEN, TONE, bloomGlare, bloomThreshold, nextFrameWeight, relit, stillness } from './post-values'

// shared/tsl/tsl.ts에 없는 것들. 화면 합성에서만 쓴다
const { getViewPosition, isBackgroundDepth, packNormalToOctahedral, rtt, sample, screenSize, unpackOctahedralToNormal } = TSL as unknown as Record<string, N>
// 효과 노드의 타입은 숫자만 받는다고 적혀 있지만 균일값 노드도 받는다. 느슨하게 부른다
type Make = (...a: unknown[]) => N
const [bloom, ao, gaussianBlur, ssr, taau] = [bloomNode, aoNode, blurNode, ssrNode, taauNode] as unknown as Make[]
const SSGI = SSGINode as unknown as new (...a: unknown[]) => N

export type Occlusion = 'none' | 'ao' | 'ssgi'

/**
 * 화면 합성의 구성. 시작할 때 기기 단계로 한 번 정한다.
 * MRT와 효과 노드가 바뀌면 모든 재질과 합성 셰이더를 다시 조립하느라 멈칫하므로(docs/web/v2/caps.md 3.5) 실행 중에는 바꾸지 않는다.
 */
export interface PipelineSetup {
  /** 시간 누적 안티에일리어싱과 키우기(TAAU). 끄면 장면을 버퍼 크기 그대로 그린다 */
  temporal: boolean
  /** 멈춰 서서 볼 때 걷는 사람과 차의 잔상을 줄인다. 화소마다 움직임 그림을 아홉 번 읽는다 */
  movers: boolean
  /** 화면 공간 가림. ao = 가림만(GTAO), ssgi = 가림과 볕 든 면에서 번지는 간접광 */
  occlusion: Occlusion
  /** 화면 공간 반사. 장면 패스에 법선과 (비출 화소 표시, 거칠기) 그림판 두 장이 는다 */
  reflection: boolean
  bloom: boolean
  /** 시간 누적이 흐린 만큼 되살리는 선명함 */
  sharpen: boolean
  /** 둘레가 어두운 곳은 열고 밝은 곳은 닫는 지역 노출 */
  localTone: boolean
}

/** 화질 칸이 실행 중에 바꾸는 것. 세기만 0으로 내리고 셰이더는 그대로 둔다 */
export interface PipelineLevel {
  ao: boolean
  bloom: boolean
}

/** 수평선 쪽 하늘이 해무를 지나는 거리의 상한(m) */
const HORIZON = 330000
/** 끈 효과의 그림판 배율. 노드는 구성에 남아 있어 그리기는 하지만 화소가 거의 없다 */
const PARKED = 0.05

const luma = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722))
const CROSS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
const DIAGONAL = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]

/** 절반 해상도 그림을 둘레 넷과 평균해 읽는다. 노면보다 2cm 높은 차선의 가장자리에 생기는 점선 같은 얼룩이 옅어진다 */
const softened = (t: N): N => {
  const px = vec2(2.5).div(screenSize)
  return [
    [1, 0.4],
    [-0.4, 1],
    [-1, -0.4],
    [0.4, -1],
  ]
    .map(([x, y]) => t.sample(screenUV.add(px.mul(vec2(x, y)))))
    .reduce((a: N, b: N) => a.add(b), t.sample(screenUV))
    .div(5)
}

/**
 * 선명함. 밝기를 0~1로 누른 값에서 위아래·좌우 넷과 견줘 대비가 견디는 만큼만 세운다(FSR1의 RCAS와 같은 한도).
 * 선형 장면값에 바로 걸면 밤의 등불과 해 번쩍임 둘레에 검은 테가 생긴다.
 */
const sharpened = (t: N, amount: N): N =>
  Fn(() => {
    const px = vec2(1).div(screenSize)
    const pressed = (c: N): N => {
      const y = luma(max(c.rgb, 0)).mul(world.exposure)
      return y.div(y.add(1))
    }
    const c = t.sample(screenUV).toVar()
    const m = pressed(c).toVar()
    const ring = CROSS.map(([x, y]) => pressed(t.sample(screenUV.add(px.mul(vec2(x, y))))).toVar())
    const lo = min(min(ring[0], ring[1]), min(ring[2], ring[3]))
    const hi = max(max(ring[0], ring[1]), max(ring[2], ring[3]))
    const hitMin = min(lo, m).div(hi.mul(4).max(1e-5))
    const hitMax = float(1).sub(max(hi, m)).div(lo.mul(4).sub(4).min(-1e-5))
    const lobe = max(float(-0.1875), min(max(hitMin.negate(), hitMax), 0)).mul(amount)
    const sharp = ring[0].add(ring[1]).add(ring[2]).add(ring[3]).mul(lobe).add(m).div(lobe.mul(4).add(1)).clamp(0, 0.998)
    const back = (v: N): N => v.div(v.oneMinus())
    const gain = back(sharp)
      .div(max(back(m), 1e-6))
      .clamp(0.5, 2)
    return vec4(c.rgb.mul(gain), c.a)
  })()

/** 장면 -> 가림·간접광 -> 반사 -> 해무 -> 시간 누적으로 키우기 -> 선명함 -> 번짐 -> 지역 노출 -> 색 보정. */
export const createPipeline = (renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, grade: N, setup: PipelineSetup, first: PipelineLevel) => {
  const pipeline = new RenderPipeline(renderer)
  const scenePass = pass(scene, camera)
  // 24비트 깊이로는 13km 밖에서 바다(0m)와 그 밑바닥(-7m)을 구별하지 못한다
  scenePass.renderTarget.depthTexture.type = FloatType
  // SSGI의 간접광 그림판(R11G11B10)을 그리지 못하는 WebGPU 기기에서는 가림만 건다
  const backend = renderer.backend as unknown as { isWebGPUBackend?: boolean }
  const occlusion: Occlusion =
    setup.occlusion === 'ssgi' && backend.isWebGPUBackend && !(renderer as unknown as { hasFeature(n: string): boolean }).hasFeature('rg11b10ufloat-renderable')
      ? 'ao'
      : setup.occlusion
  const outs: Record<string, N> = { output }
  if (setup.temporal) outs.velocity = velocity
  if (setup.reflection) {
    outs.normal = packNormalToOctahedral(normalView)
    // x = 비출 화소 표시(0이면 비추지 않는다), y = 거칠기. 비출 재질만 material.mrtNode로 덮어쓴다
    outs.surface = vec2(0, 1)
  }
  scenePass.setMRT(mrt(outs))
  if (setup.reflection) {
    const n = scenePass.getTexture('normal')
    n.type = HalfFloatType
    n.format = RGFormat
    const s = scenePass.getTexture('surface')
    s.type = UnsignedByteType
    s.format = RGFormat
  }
  const frame = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => frameId % 64)
  // 움직임은 두 값뿐이다. 기본 형식(RGBA16F)의 절반이면 된다
  if (setup.temporal) scenePass.getTexture('velocity').format = RGFormat
  const depth = scenePass.getTextureNode('depth')
  const sceneColor = scenePass.getTextureNode('output')
  const ex = world.exposure
  const level = { ...first }
  let scale = 1
  // 지금 반사를 받는 면은 밤의 노면뿐이다(shared/tsl/reflective.ts). 낮에는 그림판을 작게 둔다
  let reflecting = false

  const aoStrength = uniform(first.ao ? 1 : 0)
  /** 가림을 찾는 반경(m). 하늘에서는 건물 사이의 골목이, 거리에서는 문간과 차 밑이 어두워져야 한다 */
  const aoRadius = uniform(2.2)
  const giStrength = uniform(first.ao ? GI.strength : 0)
  const reflectStrength = uniform(REFLECT.strength).onFrameUpdate(() => {
    const on = world.night.value > 0
    if (on !== reflecting) {
      reflecting = on
      sync()
    }
    return reflectStrength.value
  })
  const reflectGlare = uniform(REFLECT.glare)
  const sharpness = uniform(SHARPEN)
  const toneStrength = uniform(TONE.strength)
  const glareMost = uniform(BLOOM.glareDay).onFrameUpdate(() => bloomGlare(world.night.value))
  const bloomStrength = uniform(first.bloom ? BLOOM.strength : 0)

  // ---------- 장면 해상도에서 ----------
  let color: N = sceneColor
  let gtao: N = null
  let gi: N = null
  let mirror: N = null
  /** 가림은 하늘빛에만 걸린다. 해가 드는 면은 그대로 둔다 */
  const sunny = (c: N): N => smoothstep(0.35, 1.1, luma(c.rgb).mul(ex))
  if (occlusion === 'ao') {
    gtao = ao(depth, null, camera)
    gtao.radius = aoRadius
    gtao.thickness.value = 1.5
    // 표본을 기본의 절반(8)으로 줄이고 옅어진 만큼 세기를 올렸다. 1440p에서 0.8ms를 아낀다
    gtao.samples.value = 8
    gtao.scale.value = 1.7
    gtao.useTemporalFiltering = setup.temporal
    // 옅은 가림은 버린다
    const k = softened(gtao.getTextureNode()).r.add(0.1).min(1)
    color = vec4(color.rgb.mul(mix(float(1), mix(k, float(1), sunny(color)), aoStrength)), color.a)
  } else if (occlusion === 'ssgi') {
    // 노드 안의 밝기 문턱(0.001)과 그림판의 정밀도는 화면 밝기를 전제한다. 밤 노출은 수백 배라 노출을 곱해 넘기고 결과를 되나눈다
    const lit = sample((uv: N) => vec4(max(sceneColor.sample(uv).rgb, 0).mul(ex), 1))
    gi = new SSGI(lit, depth, null, camera)
    gi.sliceCount.value = 1
    gi.stepCount.value = 12
    gi.radius.value = GI.radius
    gi.thickness.value = GI.thickness
    gi.giIntensity.value = GI.intensity
    gi.useTemporalFiltering = setup.temporal
    const k = softened(gi.getAONode()).r.add(0.1).min(1)
    const bounce = softened(gi.getGINode()).rgb.div(ex)
    // 받는 면의 반사율은 모른다. 그 화소의 색조에 평균 반사율을 곱해 어림한다
    const y = luma(color.rgb)
    const tint = color.rgb.div(max(y, 1e-6)).min(2).mul(GI.albedo)
    color = vec4(color.rgb.mul(mix(float(1), mix(k, float(1), sunny(color)), aoStrength)).add(bounce.mul(tint).mul(giStrength)), color.a)
  }
  const d = depth.r
  const view = getViewPosition(screenUV, d, uniform(camera.projectionMatrixInverse))
  if (setup.reflection) {
    const nt = scenePass.getTextureNode('normal')
    const st = scenePass.getTextureNode('surface')
    const normal = sample((uv: N) => unpackOctahedralToNormal(nt.sample(uv).rg))
    // SSR은 닿은 색의 알파를 덮은 몫으로 곱한다
    const opaque = sample((uv: N) => {
      const c = max(sceneColor.sample(uv).rgb, 0)
      return vec4(c.mul(min(float(1), reflectGlare.div(max(luma(c).mul(ex), 1e-4)))), 1)
    })
    mirror = ssr(opaque, depth, normal, { metalnessNode: st.r, roughnessNode: st.g, reflectNonMetals: false, camera })
    mirror.maxDistance.value = REFLECT.distance
    mirror.thickness.value = REFLECT.thickness
    mirror.quality.value = REFLECT.quality
    const hit = mirror.getTextureNode()
    const n = unpackOctahedralToNormal(nt.rg)
    const facing = dot(n, view.normalize().negate()).saturate()
    const fresnel = facing.oneMinus().pow(5).mul(0.96).add(0.04)
    // 재질은 그 자리에 이미 하늘을 비췄다. 건물이 가린 몫만큼 하늘을 빼고 닿은 색을 넣는다
    const swap = hit.rgb.sub(vec3(world.hazeSky).mul(hit.a).mul(REFLECT.skyOut))
    color = vec4(max(color.rgb.add(swap.mul(fresnel).mul(st.r).mul(reflectStrength)), 0), color.a)
  }
  // 깊이의 뜻(뒤집혔는지, NDC가 -1~1인지)은 three의 도우미가 가른다. EXT_clip_control이 없는 WebGL2는 보통 깊이다
  const wp = uniform(camera.matrixWorld).mul(vec4(view, 1)).xyz
  // 흰 잡음 대신 이웃 화소끼리 고르게 퍼지는 기울기 잡음을 쓴다. 카메라가 돌 때 화면 가장자리에 남는 점이 줄어든다
  const at = screenCoordinate.xy.add(frame.mul(5.588238))
  const seed = fract(fract(dot(at, vec2(0.06711056, 0.00583715))).mul(52.9829189))
  // 하늘도 원본처럼 해무층(920m 아래)을 빠져나갈 때까지는 공기를 지난다. 그래야 수평선이 칼로 자른 듯하지 않다
  const eye = uniform(camera.position)
  const dir = wp.sub(eye).normalize()
  const exit = eye.add(dir.mul(max(float(920).sub(eye.y), 0).div(max(dir.y, 1e-4)).min(HORIZON)))
  color = vec4(applyHaze(color.rgb, eye, select(isBackgroundDepth(d), exit, wp), seed), 1)

  // ---------- 버퍼 해상도로 ----------
  // taau()는 넘긴 것이 그림이 아니면 버퍼 크기의 그림판을 만들어 깊이·속도와 크기가 어긋난다. 장면과 같은 배율의 그림판을 직접 만든다
  const low: N = rtt(color, null, null, { resolutionScale: 1, depthBuffer: false })
  const seen = new Matrix4()
  const frameWeight = uniform(FRAME_WEIGHT.still)
  let light: number[] = []
  /** 옛 빛의 기록을 털어 내는 남은 프레임 */
  let flush = 0
  frameWeight.onFrameUpdate(() => {
    const now = camera.matrixWorld.elements
    const leapt = Math.hypot(now[12] - seen.elements[12], now[13] - seen.elements[13], now[14] - seen.elements[14]) > LEAP
    const bright = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b
    const next = [bright(world.hazeSun.value), bright(world.fillSky.value), world.night.value]
    flush = leapt || (light.length > 0 && relit(next, light)) ? FRAME_WEIGHT.hold : Math.max(0, flush - 1)
    light = next
    // 위치는 1mm, 방향은 1/10000 라디안부터 움직인 것으로 본다
    const moved = seen.elements.some((v, i) => Math.abs(v - now[i]) > (i < 12 ? 1e-4 : 1e-3))
    seen.copy(camera.matrixWorld)
    return nextFrameWeight(frameWeight.value, moved, flush > 0)
  })
  const moverStrength = uniform(setup.movers ? 1 : 0)
  const still = uniform(0).onFrameUpdate(() => stillness(frameWeight.value))
  /** 멈춰 서서 볼 때 움직이는 것과 그 둘레만 새 프레임을 많이 섞는다(post-values.ts의 MOVER) */
  const mover = (motion: N): N => {
    if (!setup.movers) return frameWeight
    const size = vec2(motion.size())
    // 이 식은 TAAU의 판 안에서 돈다. 거기서는 화면 좌표가 아니라 판의 uv로 읽는다
    const at = uv()
    const speed = (x: number, y: number): N =>
      motion
        .sample(at.add(vec2(x, y).div(size)))
        .rg.mul(size)
        .length()
    const [near, far] = MOVER.around
    const all = [[0, 0], ...CROSS.map(([x, y]) => [x * near, y * near]), ...DIAGONAL.map(([x, y]) => [x * far * 0.7, y * far * 0.7])]
    // 속도는 NDC(-1~1)라 화소로는 절반이다
    const fastest = all
      .map(([x, y]) => speed(x, y))
      .reduce((a: N, b: N) => max(a, b))
      .mul(0.5)
    return mix(frameWeight, max(frameWeight, float(MOVER.weight)), smoothstep(MOVER.from, MOVER.to, fastest).mul(still).mul(moverStrength))
  }
  let resolved: N = low
  if (setup.temporal) {
    const upscaled = taau(low, depth, scenePass.getTextureNode('velocity'), camera)
    upscaled.currentFrameWeight = mover(scenePass.getTextureNode('velocity'))
    resolved = upscaled.getTextureNode()
  }
  let out: N = setup.sharpen ? sharpened(resolved, sharpness) : resolved.sample(screenUV)
  let glow: N = null
  if (setup.bloom) {
    // 번짐의 문턱은 화면 밝기의 절댓값이라 노출을 곱해 넘긴다. 해 번쩍임과 윤슬은 수백까지 올라가 그대로 넘기면 둘레가 하얗게 덮인다
    const lit = max(resolved.rgb, 0).mul(ex)
    const capped = lit.mul(min(float(1), glareMost.div(max(luma(lit), 1e-4))))
    const threshold = uniform(BLOOM.day).onFrameUpdate(() => bloomThreshold(world.night.value))
    // 밤에는 휘도가 아니라 가장 센 채널로 거른다. 붉거나 푸른 간판은 눈부시게 켜져 있어도 휘도가 낮아(0.2~0.6) 휘도로는 흰 창과 등만 번진다
    const strongest = mix(luma(lit), max(lit.r, max(lit.g, lit.b)), world.night)
    const passed = capped.mul(smoothstep(threshold, threshold.add(mix(float(0.01), float(BLOOM.soft), world.night)), strongest))
    const radius = uniform(BLOOM.radius).onFrameUpdate(() => BLOOM.radius + (BLOOM.nightRadius - BLOOM.radius) * Math.min(1, Math.max(0, world.night.value)))
    glow = bloom(vec4(passed.mul(mix(float(1), float(BLOOM.nightGain), world.night)), 1), bloomStrength, radius, 0)
    out = out.add(vec4(glow.rgb.div(ex), 0))
  }
  let around: N = null
  if (setup.localTone) {
    // 둘레의 밝기: 로그 휘도를 1/4씩 두 번 줄이고(2x2 묶음 넷을 읽어 빠지는 화소가 없다) 화면 높이 TONE.rows칸으로 흐린다
    const stops = (c: N): N =>
      log2(
        luma(max(c.rgb, 0))
          .mul(ex)
          .clamp(2 ** -10, 2 ** 4),
      )
    const quarter = (read: (uv: N) => N): N => {
      const px = vec2(0.25).div(screenSize)
      return DIAGONAL.map(([x, y]) => read(screenUV.add(px.mul(vec2(x, y)))))
        .reduce((a: N, b: N) => a.add(b))
        .div(4)
    }
    const a: N = rtt(vec4(vec3(quarter((uv) => stops(resolved.sample(uv)))), 1), null, null, { resolutionScale: 0.25, depthBuffer: false })
    const b: N = rtt(vec4(vec3(quarter((uv) => a.sample(uv).r)), 1), null, null, { resolutionScale: 1 / 16, depthBuffer: false })
    around = gaussianBlur(b, null, TONE.sigma)
    // 가운데 회색(0.18)보다 둘레가 몇 스톱 어두운가
    const below = float(Math.log2(0.18)).sub(around.getTextureNode().sample(screenUV).r)
    const up = below.sub(TONE.openFrom).max(0).mul(TONE.openShare).min(TONE.openMost)
    const down = below.negate().sub(TONE.closeFrom).max(0).mul(TONE.closeShare).min(TONE.closeMost)
    // 어두운 둘레 안의 밝은 화소(볕 든 벽, 간판, 하늘 조각)는 덜 열고, 밝은 둘레 안의 어두운 화소는 닫지 않는다
    // 가장 밝은 채널로 본다. 파란 하늘은 휘도가 낮아 휘도로 재면 다리 밑에 붙은 하늘까지 열려 밝은 테가 생긴다. 무채색에 가까운 그늘은 휘도와 같다
    const own = max(max(out.r, out.g), max(out.b, 0)).mul(ex)
    const strength = toneStrength.mul(uniform(1).onFrameUpdate(() => 1 - world.night.value))
    const open = up.exp2().sub(1).div(own.div(TONE.openKnee).pow2().add(1))
    const close = down
      .negate()
      .exp2()
      .oneMinus()
      .div(float(TONE.closeKnee).div(own.max(1e-4)).pow2().add(1))
    out = vec4(out.rgb.mul(open.sub(close).mul(strength).add(1)), 1)
  }
  pipeline.outputColorTransform = false
  pipeline.outputNode = grade(out)

  const size = new Vector2()
  const sync = () => {
    scenePass.setResolutionScale(scale)
    low.setResolutionScale(setup.temporal ? scale : 1)
    // 가림·간접광·반사의 배율은 버퍼 기준이다. 장면이 낮아지면 함께 낮춘다
    if (gtao) gtao.resolutionScale = (level.ao ? 0.5 : PARKED) * scale
    if (gi) gi.resolutionScale = (level.ao ? 0.5 : PARKED) * scale
    if (mirror) mirror.resolutionScale = (reflecting ? 0.5 : PARKED) * scale
    glow?.setResolutionScale(level.bloom ? 0.5 : PARKED)
    // 흐림의 폭이 화면 크기와 상관없게 그림판의 높이를 고정한다
    if (around) around.resolutionScale = Math.min(1, TONE.rows / Math.max(1, renderer.getDrawingBufferSize(size).y / 16))
  }
  sync()

  return {
    pipeline,
    scenePass,
    setup: { ...setup, occlusion },
    /** 화질 칸이 바뀔 때. 세기 균일값과 그림판의 크기만 바꾼다 */
    setLevel(l: PipelineLevel) {
      Object.assign(level, l)
      aoStrength.value = l.ao ? 1 : 0
      giStrength.value = l.ao ? GI.strength : 0
      bloomStrength.value = l.bloom ? BLOOM.strength : 0
      sync()
    },
    /** 장면을 버퍼의 몇 배로 그릴지. 버퍼 크기가 바뀐 뒤에도 부른다. 시간 누적이 없으면 늘 1이다 */
    setScale(s: number) {
      scale = setup.temporal ? s : 1
      sync()
    },
    get scale() {
      return scale
    },
    /** 화면에서 값을 찾을 때 실행 중에 바꿔 보는 균일값 */
    tune: {
      motion: FRAME_WEIGHT,
      aoStrength,
      aoRadius,
      giStrength,
      reflectStrength,
      reflectGlare,
      sharpness,
      toneStrength,
      bloomStrength,
      glareMost,
      frameWeight,
      moverStrength,
      gi,
      mirror,
      glow,
      sync,
    },
  }
}

export type Pipeline = ReturnType<typeof createPipeline>
