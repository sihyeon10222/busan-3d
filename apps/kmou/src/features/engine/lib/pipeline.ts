import {
  builtinAOContext,
  builtinIndirectDiffuseContext,
  builtinIndirectSpecularContext,
  metalness,
  packNormalToOctahedral,
  roughness,
  rtt,
  sample,
  screenSize,
  unpackOctahedralToNormal,
  velocityViewZ,
} from 'three/tsl'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { ssgi } from 'three/addons/tsl/display/SSGINode.js'
import { ssr } from 'three/addons/tsl/display/SSRNode.js'
import { reprojectedBeauty } from 'three/addons/tsl/display/ReprojectedBeautyNode.js'
import { FloatType, RGBAFormat, RGFormat, RenderPipeline, UnsignedByteType, type PerspectiveCamera, type Scene, type WebGPURenderer } from 'three/webgpu'
import {
  dot,
  float,
  fract,
  max,
  min,
  mix,
  mrt,
  normalView,
  output,
  pass,
  screenCoordinate,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
  velocity,
  type N,
} from '../../../shared/tsl/tsl'
import { applyHaze, world, type Air } from '../../../shared/tsl/world'
import { localTone } from './local-tone'
import { sharpened } from './sharpen'

/** 이보다 거친 면에는 화면 반사를 쓰지 않는다 */
const GLOSSY = 0.36
/** 바깥에서 반사 광선이 쫓는 거리(m) */
const OUTDOORS = 140

export interface Quality {
  /** 화면 공간 가림. 눈높이 거리에서만 의미가 있다 */
  ao: boolean
  bloom: boolean
  traa: boolean
  /** 화면 전역 조명: 햇빛이 닿은 면이 둘레를 비춘다. 가림도 여기서 나온다 */
  gi?: boolean
  /** 화면 반사: 광택 바닥과 유리가 둘레를 비춘다 */
  reflections?: boolean
  /** 전역 조명과 반사의 표본을 더 쓴다(최고 단계) */
  fine?: boolean
  /** 그늘을 열고 밝은 벽을 누르는 지역 노출 */
  tone?: boolean
  /** 시간 누적이 흐린 만큼 되살리는 선명함(0~1) */
  sharpen?: number
  /** 렌즈 가장자리의 색 어긋남(화면 너비에 대한 몫) */
  fringe?: number
}

/** 흰 잡음 대신 이웃 화소끼리 고르게 퍼지는 기울기 잡음. 카메라가 돌 때 화면 가장자리에 남는 점이 줄어든다 */
const dither = () => {
  const frame = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => frameId % 64)
  const at = screenCoordinate.xy.add(frame.mul(5.588238))
  return fract(fract(dot(at, vec2(0.06711056, 0.00583715))).mul(52.9829189))
}

/** 깊이에서 세계 좌표를 되찾아 공기 원근을 건다. 하늘(깊이 0)은 공기층을 끝까지 지난다. */
const withHaze = (color: N, depth: N, camera: PerspectiveCamera, air: Air): N => {
  const d = depth.r
  const clip = vec4(vec2(screenUV.x, screenUV.y.oneMinus()).mul(2).sub(1), d.max(1e-9), 1)
  const vp = uniform(camera.projectionMatrixInverse).mul(clip)
  const wp = uniform(camera.matrixWorld).mul(vec4(vp.xyz.div(vp.w), 1)).xyz
  // 등불(shared/scene/light-points)은 제 거리만큼의 공기를 이미 지나왔고, 그 밝기를 알파에 적어 두었다. 뒤의 배경까지의 공기를 다시 지나게 하면
  // 지평선을 등진 등이 백 분의 일로 옅어진다. 그 몫은 떼어 두었다가 그대로 더한다
  const lum = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722)).max(1e-7)
  const own = color.rgb.mul(color.a.sub(1).max(0).div(world.exposure).div(lum).min(1)).toVar()
  return vec4(applyHaze(color.rgb.sub(own), uniform(camera.position), wp, d.lessThanEqual(0), air, dither(), own), 1)
}

/** 렌즈가 번지게 하는 빛: 문턱 위의 빛을 넓게 흩는다. 해 번쩍임은 수백까지 올라가 그대로 넘기면 둘레가 하얗게 덮인다 */
const GLARE = 26

/**
 * 화면을 그리는 차례를 짠다.
 * - 가벼운 길(전역 조명과 반사가 꺼졌을 때): 장면 -> 가림 -> 공기 -> 시간 누적 AA -> 선명함 -> 번짐 -> 지역 노출 -> 색 보정
 * - 무거운 길: 깊이·법선만 먼저 그리고, 앞 프레임의 화면을 지금 자리로 옮겨 전역 조명과 반사를 구한 뒤 재질이 그것을 받아 장면을 그린다.
 *   장면을 두 번 그리는 대신 빛이 재질의 반사율을 제대로 지난다(three r188의 builtinIndirect*Context).
 */
export const createPipeline = (renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, grade: N, air: Air, first: Quality) => {
  const pipeline = new RenderPipeline(renderer)
  const aoStrength = uniform(1)
  /** 가림을 찾는 반경(m). 하늘에서는 건물 사이의 골목이, 거리에서는 문간과 차 밑이 어두워져야 한다 */
  const aoRadius = uniform(2.2)
  const full = !!(first.gi || first.reflections)
  let reach: (indoor: boolean) => void = () => {}

  const scenePass = pass(scene, camera)
  // 24비트 깊이로는 먼바다(0m)와 그 밑바닥(-7m)을 구별하지 못한다
  scenePass.renderTarget.depthTexture.type = FloatType
  const prePass = full ? pass(scene, camera) : null
  let depth: N
  let motion: N
  let normal: N = null
  if (prePass) {
    prePass.transparent = false
    prePass.renderTarget.depthTexture.type = FloatType
    // 법선이 색 자리를 차지하므로 이 그리기는 빛을 계산하지 않는다
    prePass.setMRT(mrt({ output: packNormalToOctahedral(normalView), metalrough: vec2(metalness, roughness), velocity: vec3(velocity, velocityViewZ) }))
    const mr = prePass.getTexture('metalrough')
    mr.type = UnsignedByteType
    mr.format = RGFormat
    prePass.getTexture('velocity').format = RGBAFormat
    depth = prePass.getTextureNode('depth')
    motion = prePass.getTextureNode('velocity')
    const packed = prePass.getTextureNode()
    normal = sample((uv: N) => unpackOctahedralToNormal(packed.sample(uv).rg))
  } else {
    scenePass.setMRT(first.traa ? mrt({ output, velocity }) : mrt({ output }))
    depth = scenePass.getTextureNode('depth')
    motion = first.traa ? scenePass.getTextureNode('velocity') : null
  }

  /**
   * 화소의 1/4만 센 그림을 부드럽게 읽는다. 셈은 4x4 화소를 한 벌로 방향을 나눠 맡으므로, 그 네모를 두 겹 선형으로 네 번 읽으면 한 벌이 다 모인다.
   * 시간 누적만으로는 희고 고른 벽(배의 회랑)에 모래알 같은 얼룩이 남는다. 깊이가 다른 이웃은 뺀다(기둥 둘레에 테가 생기지 않게)
   */
  const gathered = (maps: N[]): N[] => {
    const here = depth.sample(screenUV).r.max(1e-7)
    const texel = vec2(2).div(screenSize)
    const sums: N[] = maps.map((m) => m.sample(screenUV).mul(0.25))
    let whole: N = float(0.25)
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const at = screenUV.add(vec2(x, y).mul(texel))
      const w = depth.sample(at).r.max(1e-7).div(here).log().abs().mul(-28).exp().toVar()
      maps.forEach((m, i) => (sums[i] = sums[i].add(m.sample(at).mul(w))))
      whole = whole.add(w)
    }
    return sums.map((s) => s.div(whole))
  }

  /** 무거운 길에서 재질에 넘길 간접광. 앞 프레임의 화면을 여러 번 읽으므로 한 번 옮겨 둔 것을 쓴다 */
  const indirect = (q: Quality) => {
    if (!prePass) return null
    const previous = rtt(reprojectedBeauty(scenePass, prePass))
    let context: N = null
    const chain = (name: string, value: N) =>
      (context = context ? context[name](value) : ({ builtinAOContext, builtinIndirectDiffuseContext, builtinIndirectSpecularContext } as N)[name](value))
    if (q.gi) {
      const g: N = ssgi(previous, depth, normal, camera)
      // 화소의 1/4만 계산하고 시간 누적으로 메운다. 온 해상도에서는 3.7MP에 9ms가 들었다(M4 Pro)
      g.resolutionScale = 0.5
      g.sliceCount.value = q.fine ? 2 : 1
      g.stepCount.value = 8
      g.giIntensity.value = 8
      g.radius.value = 10
      g.useTemporalFiltering = q.traa
      // 재질은 이 복사조도를 그대로 더하고, 제 하늘빛에는 가림(1 - 알파)을 곱한다
      const [light, open] = gathered([g.getGINode(), g.getAONode()])
      // 재질마다 여러 번 읽지 않게 화면에서 한 번 섞어 둔다
      const soft = rtt(vec4(light.rgb, open.r))
      const s = soft.sample(screenUV)
      chain('builtinIndirectDiffuseContext', vec4(s.rgb.mul(Math.PI), s.a.oneMinus().mul(aoStrength)))
    } else if (q.ao) {
      const g: N = ao(depth, normal, camera)
      g.resolutionScale = 0.5
      g.radius = aoRadius
      g.thickness.value = 1.5
      g.samples.value = 8
      g.scale.value = 1.7
      g.useTemporalFiltering = q.traa
      const soft = rtt(vec4(gathered([g.getTextureNode()])[0].r))
      chain('builtinAOContext', mix(float(1), soft.sample(screenUV).r, aoStrength))
    }
    if (q.reflections) {
      const mr = prePass.getTextureNode('metalrough')
      // 반사를 쓰는 것은 광택 있는 면뿐이다(아래의 glossy). 거친 면(잎, 땅, 벽)은 광선을 쏘기 전에 버린다.
      // SSRNode는 "금속성 0이면 버린다"만 알므로 그 자리에 "광택이 있는가"를 넣는다. 다 쏘면 숲길 눈높이에서 28ms가 든다(M4 Pro, 3.7MP)
      const r: N = ssr(previous, depth, normal, { camera, metalnessNode: mr.g.lessThan(GLOSSY).toFloat(), roughnessNode: mr.g, reflectNonMetals: false })
      // 장면의 단위가 m이다. 먼 창과 차가 길 건너 건물까지 비추게 한다. 닿지 못한 광선은 재질의 환경(shared/tsl/surroundings.ts)이 메운다
      r.maxDistance.value = OUTDOORS
      reach = (indoor) => {
        // 방 안에서는 화면 가득 광택 바닥이라 길 건너까지 쫓으면 27ms가 든다(M4 Pro, 3.7MP). 방 크기만큼만 쫓는다
        r.maxDistance.value = indoor ? (q.fine ? 11 : 4) : OUTDOORS
        r.quality.value = indoor ? (q.fine ? 0.16 : 0.07) : q.fine ? 0.45 : 0.35
      }
      r.thickness.value = 0.35
      // 온 해상도, 품질 0.6에서는 3.7MP에 20ms가 들었다(M4 Pro)
      // 절반 해상도로 계산한다. 온 해상도는 5.2MP에서 40~87ms, 0.7배도 29~47ms가 들어 최고 단계가 초당 30장을 못 냈다(M4 Pro)
      r.resolutionScale = 0.5
      r.quality.value = q.fine ? 0.45 : 0.35
      // 햇빛이 닿은 작은 면이 반짝이는 점으로 튀지 않게 누른다
      r.maxLuminance.value = 2.5
      // 거친 면의 반사는 절반 해상도에서 점 잡음으로 보인다. 광택 있는 면(바닥, 화이트보드, 금속)만 남기고 나머지는 하늘 환경맵에 맡긴다
      const glossy = smoothstep(GLOSSY, 0.2, mr.sample(screenUV).g)
      chain('builtinIndirectSpecularContext', r.getTextureNode().sample(screenUV).mul(glossy))
    }
    return context
  }

  const build = (q: Quality): N => {
    let color: N = scenePass.getTextureNode('output')
    if (prePass) scenePass.contextNode = indirect(q)
    else if (q.ao) {
      const g: N = ao(depth, null as never, camera)
      g.resolutionScale = 0.5
      g.radius = aoRadius
      g.thickness.value = 1.5
      // 표본을 기본의 절반(8)으로 줄이고 옅어진 만큼 세기를 올렸다. 1440p에서 0.8ms를 아낀다
      g.samples.value = 8
      g.scale.value = 1.7
      g.useTemporalFiltering = q.traa
      // 노면보다 2cm 높은 차선의 가장자리에 점선 같은 얼룩이 생긴다. 둘레와 평균해 옅게 하고, 옅은 가림은 버린다
      const t: N = g.getTextureNode()
      const px = vec2(2.5).div(screenSize)
      const around = [
        [1, 0.4],
        [-0.4, 1],
        [-1, -0.4],
        [0.4, -1],
      ].map(([x, y]) => t.sample(screenUV.add(px.mul(vec2(x, y)))).r)
      const k = around
        .reduce((a: N, b: N) => a.add(b), t.r)
        .div(5)
        .add(0.1)
        .min(1)
      // 가림은 하늘빛에만 걸린다. 해가 드는 면은 그대로 둔다
      const sunny = smoothstep(0.35, 1.1, dot(color.rgb, vec3(0.2126, 0.7152, 0.0722)).mul(world.exposure))
      color = vec4(color.rgb.mul(mix(float(1), mix(k, float(1), sunny), aoStrength)), color.a)
    }
    color = withHaze(color, depth, camera, air)
    if (q.traa) {
      color = traa(color, depth, motion, camera)
    } else if (q.tone || q.bloom) {
      color = rtt(color)
    }
    const seen = color
    if (q.sharpen) color = sharpened(seen, q.sharpen)
    else if (q.traa || q.tone || q.bloom) color = seen.sample(screenUV)
    if (q.fringe) {
      // 붉은빛과 푸른빛이 가장자리로 갈수록 서로 반대로 조금 어긋난다. 밝기(선명함을 건 값)의 비로 옮겨 선명함을 잃지 않는다
      const from = screenUV.sub(0.5)
      const off = from.mul(dot(from, from)).mul(q.fringe * 4)
      const own = seen.sample(screenUV).rgb.max(1e-6)
      const ratio = vec3(seen.sample(screenUV.sub(off)).r.div(own.r), 1, seen.sample(screenUV.add(off)).b.div(own.b)).clamp(0.5, 2)
      color = vec4(color.rgb.mul(ratio), 1)
    }
    if (q.bloom) {
      const ex = world.exposure
      const lit = max(seen.rgb, 0).mul(ex)
      const capped = lit.mul(min(float(1), float(GLARE).div(dot(lit, vec3(0.2126, 0.7152, 0.0722)).max(1e-4))))
      // 밤에는 켜진 창과 등만 번진다. 낮에는 볕 든 흰 벽과 구름의 가장자리도 아주 옅게 번져 렌즈를 지난 느낌을 준다
      const b: N = bloom(vec4(capped, 1), mix(float(0.075), float(0.13), world.night), 0.62, mix(float(1.5), float(6), world.night))
      b.smoothWidth.value = 1.5
      color = color.add(vec4(b.rgb.div(ex), 0))
    }
    if (q.tone) {
      const t = localTone(seen)
      // 밤의 어둠은 열지 않는다
      color = vec4(color.rgb.mul(mix(t.gain(color), float(1), world.night.mul(0.75))), 1)
    }
    // 시간 누적이 없는 화질은 화면의 톱니를 마지막에 한 번 다듬는다. 눈에 보이는 밝기로 골라야 하므로 색을 다 입힌 뒤에 한다
    if (q.traa) return grade(color)
    const done = rtt(grade(color))
    return fxaa(done)
  }

  pipeline.outputColorTransform = false
  pipeline.outputNode = build(first)
  return {
    pipeline,
    scenePass,
    sceneColor: scenePass.getTextureNode('output') as N,
    depth,
    full,
    aoStrength,
    aoRadius,
    /** 카메라가 건물 안에 있는지 알린다. 반사가 쫓는 거리를 방 크기로 줄인다 */
    setIndoor: (indoor: boolean) => reach(indoor),
  }
}
