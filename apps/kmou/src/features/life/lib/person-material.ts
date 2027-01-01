import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { movingTransform } from '../../../shared/scene/moving-batch'
import {
  abs,
  attribute,
  dot,
  float,
  fract,
  mix,
  normalize,
  positionGeometry,
  select,
  smoothstep,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { dissolve } from '../../../shared/tsl/dissolve'
import { maps } from '../../../shared/tsl/world'
import type { bakeClips } from './clips'
import { light } from './solid-material'

/** scripts/kit/person.py의 KIND */
const KIND = { skin: 1, hair: 2, top: 3, bottom: 4, bag: 5, shoe: 6 }

/** 뼈 넷의 행렬을 무게대로 섞어 정점을 옮긴다. row = 몸짓 그림의 줄 */
const skinner = (clips: ReturnType<typeof bakeClips>) => {
  const map = texture(clips.texture)
  const bone = attribute('bone', 'uvec4')
  const weight = attribute('wt', 'vec4')
  /** 섞인 행렬의 k번째 행 */
  const line = (row: N, k: number): N => {
    const at = (i: 'x' | 'y' | 'z' | 'w'): N =>
      map
        .sample(
          vec2(
            bone[i]
              .toFloat()
              .mul(3)
              .add(k + 0.5)
              .div(clips.width),
            row.div(clips.height),
          ),
        )
        .level(0)
        .mul(weight[i])
    return at('x').add(at('y')).add(at('z')).add(at('w'))
  }
  return (v: N, row: N, other: N, blend: N): N => {
    const r = [0, 1, 2].map((k) => dot(mix(line(row, k), line(other, k), blend), v))
    return vec3(r[0], r[1], r[2])
  }
}

/**
 * 사람의 재질. 옷과 머리의 색은 사람마다 다르고(인스턴스), 눈과 눈썹, 입술, 지퍼, 단추처럼 작은 것은 쉬는 자세의 자리로 그린다.
 * iPose의 넷째 값 = 보이는 정도(0~1)
 * iAnim = 지금 줄, 이전 프레임의 줄, 섞을 줄, 섞는 정도 / iTint = 윗옷 색, 피부 밝기 / iLow = 바지 색, 머리 밝기 / iMore = 가방 색, 신의 밝기
 */
export const createPersonMaterial = (ctx: CampusContext, clips: ReturnType<typeof bakeClips>, span: number) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'life-person'
  const skin = skinner(clips)
  const anim = attribute('iAnim', 'vec4')
  const rest = positionGeometry.xyz.mul(span)
  const nrm = attribute('normal', 'vec4')
  const t = movingTransform(
    (before) => skin(vec4(rest, 1), before ? anim.y : anim.x, anim.z, anim.w),
    normalize(skin(vec4(nrm.xyz, 0), anim.x, anim.z, anim.w)),
  )
  m.positionNode = t.position
  m.normalNode = t.normal
  const p = varying(rest)
  const code = varying(nrm.w.mul(127).round()).setInterpolation('flat')
  const kind = code.mod(16).toVar('kind')
  const style = code.div(16).floor().toVar('style')
  const is = (k: number): N => select(kind.sub(k).abs().lessThan(0.5), float(1), float(0))
  const like = (k: number): N => select(style.sub(k).abs().lessThan(0.5), float(1), float(0))
  const own = varying(attribute('col', 'vec4'))
  const low = varying(attribute('iLow', 'vec4'))
  const more = varying(attribute('iMore', 'vec4'))
  const side = abs(p.z)
  const front = smoothstep(0.0, 0.02, p.x)
  const oval = (y: number, z: number, h: number, w: number): N => smoothstep(1.25, 0.8, vec2(p.y.sub(y).div(h), side.sub(z).div(w)).length())

  // 얼굴
  const face = smoothstep(0.05, 0.062, p.x).toVar('face')
  const hairColor = vec3(0.022, 0.016, 0.013).mul(low.a)
  const tone = vec3(0.6, 0.36, 0.25).mul(t.tint.a)
  let flesh: N = mix(tone, tone.mul(vec3(1.02, 0.74, 0.7)), oval(1.583, 0.04, 0.02, 0.022).mul(face).mul(0.35))
  flesh = mix(flesh, tone.mul(vec3(0.86, 0.46, 0.45)), oval(1.5488, 0, 0.0088, 0.0205).mul(face).mul(0.75))
  flesh = mix(flesh, vec3(0.36, 0.33, 0.31), oval(1.6162, 0.031, 0.0046, 0.0122).mul(face))
  flesh = mix(flesh, vec3(0.018, 0.012, 0.009), oval(1.6166, 0.031, 0.0054, 0.0064).mul(face))
  flesh = mix(flesh, vec3(0.03, 0.02, 0.018), oval(1.6225, 0.0315, 0.0019, 0.0145).mul(face).mul(0.9))
  flesh = mix(flesh, hairColor.mul(1.6), oval(1.6435, 0.0335, 0.0032, 0.0165).mul(face).mul(0.6))

  // 윗옷: 지퍼, 열린 앞섶 사이의 안옷, 단추
  const noise = maps.noise.sample(vec2(p.z.add(p.x.mul(0.7)).add(more.r), p.y).mul(1.9)).toVar('cloth')
  const weave = noise.x.mul(0.18).add(0.91)
  const top = t.tint.rgb
  const gap = mix(float(0.026), float(0.078), smoothstep(1.4, 0.98, p.y))
  const open = smoothstep(gap.add(0.005), gap, side)
    .mul(front)
    .mul(like(2))
    .mul(smoothstep(0.5, 0.52, p.y))
  const inner = mix(vec3(0.62, 0.61, 0.59), vec3(0.035, 0.037, 0.042), smoothstep(0.45, 0.55, more.g.mul(7).fract()))
  let coat: N = mix(top, inner, open)
  const zip = smoothstep(0.0065, 0.004, side).mul(front).mul(like(1))
  coat = mix(coat, vec3(0.32, 0.32, 0.33), zip)
  const each = fract(p.y.mul(11.8)).sub(0.5).div(11.8)
  const button = smoothstep(0.0062, 0.0042, vec2(each, p.z).length())
    .mul(front)
    .mul(like(3).add(like(4)))
  coat = mix(coat, vec3(0.42, 0.42, 0.41), button.mul(0.8))
  const placket = smoothstep(0.0022, 0.0008, abs(p.z.sub(0.015)))
    .mul(front)
    .mul(like(3).add(like(4)))
  coat = coat.mul(placket.mul(0.3).oneMinus())

  // 바지의 허리띠, 운동화의 밑창
  const belt = smoothstep(1.002, 1.006, p.y)
  const trousers = mix(low.rgb, vec3(0.016, 0.014, 0.013), belt)
  const sole = smoothstep(0.026, 0.022, p.y).mul(step01(more.a, 0.12))
  const shoes = mix(vec3(more.a), vec3(0.62, 0.61, 0.58), sole)

  const albedo = own.rgb
    .mul(own.rgb)
    .mul(
      mix(vec3(1), flesh, is(KIND.skin))
        .mul(mix(vec3(1), hairColor, is(KIND.hair)))
        .mul(mix(vec3(1), coat.mul(weave), is(KIND.top)))
        .mul(mix(vec3(1), trousers.mul(weave), is(KIND.bottom)))
        .mul(mix(vec3(1), more.rgb, is(KIND.bag)))
        .mul(mix(vec3(1), shoes, is(KIND.shoe))),
    )
    // 겨드랑이와 가랑이, 턱 밑은 서로 비추지 못해 어둡다
    .mul(own.a.mul(0.45).add(0.55))
    .toVar('personColor')
  m.colorNode = albedo
  m.aoNode = own.a
  m.roughnessNode = float(0.86)
    .sub(is(KIND.skin).mul(0.34))
    .sub(is(KIND.hair).mul(0.36))
    .sub(is(KIND.shoe).add(is(KIND.bag)).mul(0.28))
  light(m, ctx, albedo)
  // 코앞과 그리는 거리의 끝, 드나들 때에는 화소를 흩어 서서히 없앤다. 그림자도 함께 옅어진다
  ;(m as unknown as { maskNode: N }).maskNode = dissolve(varying(t.pose.w))
  return m
}

const step01 = (v: N, edge: number): N => select(v.greaterThan(edge), float(1), float(0))
