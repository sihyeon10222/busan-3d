import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { normalFlat, normalWorldGeometry } from 'three/tsl'
import { applyCityLight } from '../../city'
import { bump, lum, stepBl } from '../../../shared/tsl/math'
import {
  attribute,
  cameraViewMatrix,
  float,
  max,
  mix,
  normalView,
  normalize,
  positionView,
  positionWorld,
  pow,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { screenScale } from './screen-scale'

const flatView = normalFlat as unknown as N
const smooth = normalWorldGeometry as unknown as N

/** 바위에 부딪쳐 오른 흰 물의 스위치(0이면 끔) */
export const rockSpray = uniform(1)

/** 지층이 기운 방향. 원본 절벽의 층은 바다 쪽으로 조금 기울어 있다 */
const BED = vec3(0.2, 0.97, 0.13)

/**
 * 태종대 절벽과 그 사이의 땅. 얇게 켜가 진 바위가 켜와 거의 직각으로 쪼개진 모습을 만든다.
 * 켜는 기운 층을 따라 길게 늘인 노이즈, 덩어리는 층 방향으로 납작한 칸 무늬이고, 덩어리마다 밝기와 면의 방향이 다르다.
 * 칸의 경계를 어둡게만 그리면 갈라진 진흙처럼 보이므로, 경계는 가늘게 두고 면의 기울기로 모난 모습을 낸다.
 * 형상을 줄이면서 둥글어진 꼭짓점 법선은 가까이에서 면 법선과 섞어 되살린다.
 */
export const createRockMaterial = (clock: N = float(0)) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'landmark-rock'
  const col = varying(attribute('col', 'vec4'))
  const base = col.rgb.mul(col.rgb)
  const P = positionWorld
  const dist = P.sub(screenScale.eye).length()
  const near = smoothstep(80, 420, dist).oneMinus().toVar()
  const w0 = pow(smooth.abs(), vec3(5)).toVar()
  const w = w0.div(w0.x.add(w0.y).add(w0.z)).toVar('rockBlend')
  /** 넓은 얼룩과 층의 굽이 */
  const wide = maps.noise.sample(P.xz.add(P.y.mul(0.7)).div(38)).toVar()
  const bed = P.dot(BED).add(wide.x.sub(0.5).mul(1.5)).toVar()
  const along = P.x.mul(0.8).add(P.z.mul(0.6))
  // 켜: 굵은 층(약 1.5m)과 얇은 켜(10~30cm)
  const strata = maps.noise.sample(vec2(along.mul(0.05), bed.mul(0.62)).div(4)).toVar()
  const thin = maps.noise.sample(vec2(along.mul(0.35), bed.mul(5.5)).div(8)).z.toVar()
  const tri = (map: N, side: number, up: number, top: number, y: N = P.y): N =>
    map
      .sample(vec2(P.z.div(side), y.div(up)))
      .mul(w.x)
      .add(map.sample(P.xz.div(top)).mul(w.y))
      .add(map.sample(vec2(P.x.div(side), y.div(up))).mul(w.z))
  // 덩어리(폭 2.4m, 높이 0.9m)와 돌 사진의 무늬
  const block = tri(maps.voro, 24 * 2.4, 24 * 0.9, 24 * 1.7, bed).toVar()
  const grain = tri(maps.detailB, 5.2, 5.2, 5.2).g.toVar()
  const joint = smoothstep(0.015, 0.09, block.w).toVar()
  // 코앞(70m 안)에서는 덩어리가 다시 손바닥~팔 길이로 쪼개진다
  const close = smoothstep(25, 90, dist).oneMinus().toVar()
  const chip = tri(maps.voro, 24 * 0.75, 24 * 0.26, 24 * 0.55, bed.add(strata.z.mul(0.8))).toVar()
  const split = smoothstep(0.02, 0.12, chip.w)
  const detail = mix(float(1), grain.mul(1.7), near.mul(0.55).add(0.35))

  // 멀리서 보는 색에는 따뜻한 갈색이 짙다. 원본의 절벽은 잿빛 도는 크림색이고 갈색은 녹물이 든 자리에만 있다
  let c: N = mix(base, vec3(1.16, 1, 0.82).mul(lum(base)), 0.5)
    .mul(detail)
    .mul(mix(float(1.08), block.x.mul(1.05).add(0.56).mul(joint.mul(0.5).add(0.5)), near))
    .mul(mix(float(1), chip.x.mul(0.8).add(0.62).mul(split.mul(0.4).add(0.6)), close))
    .mul(strata.y.mul(1.1).add(0.45))
    .mul(mix(float(1), thin.mul(1.7).add(0.15), near))
    .mul(mix(float(1.05), float(1.35), near))
  // 사진(taejongdae_05, 14)의 절벽은 잿빛 바위에 녹물 든 켜가 드문드문 끼어 있다. 볕 든 면이 흰 석고처럼 뜨지 않게 조금 어둡게 둔다
  c = mix(c, vec3(1, 0.99, 0.95).mul(lum(c)), 0.35).mul(0.74)
  c = mix(c, c.mul(vec3(1.35, 0.92, 0.58)), stepBl(strata.x.add(wide.y.sub(0.5).mul(0.6)), 0.52, 0.66).mul(0.55))
  // 물이 고이지 않는 선반마다 마른 풀과 덤불이 앉는다
  const ledge = stepBl(smooth.y.add(wide.y.sub(0.5).mul(1.5)).add(grain.sub(0.5).mul(0.35)), 0.76, 0.94).mul(
    smoothstep(11, 21, P.y.add(wide.x.sub(0.5).mul(16))),
  )
  const plants = mix(vec3(0.03, 0.052, 0.012), vec3(0.15, 0.125, 0.045), stepBl(wide.w.mul(0.5).add(thin.mul(0.5)), 0.42, 0.62)).mul(grain.mul(1.3).add(0.35))
  c = mix(c, plants, ledge.mul(0.88))
  const wet = stepBl(P.y.add(wide.y.sub(0.5).mul(1.8)).add(thin.sub(0.5)), 2.3, 0.7)
  c = mix(c, c.mul(vec3(0.27, 0.28, 0.25)), wet.mul(0.88)).toVar('rockColor')
  // 너울이 부딪쳐 바위를 타고 오른 흰 물. 수면의 거품은 배 높이에서 비스듬히 눌려 보이지 않으므로 선 면에 입혀야 물가가 희게 읽힌다
  const swash = maps.noise.sample(vec2(along.mul(0.09).add(clock.mul(0.02)), P.y.mul(0.16)).div(1)).toVar()
  const reachUp = wide.z.mul(1.6).add(swash.x.mul(2.2)).add(0.1)
  const spray = stepBl(P.y, reachUp, reachUp.mul(0.45))
    .mul(stepBl(swash.y.mul(0.6).add(swash.z.mul(0.4)), 0.36, 0.56))
    .mul(rockSpray)
  c = mix(c, vec3(0.72, 0.75, 0.76), spray.mul(0.85)).toVar('rockSprayed')
  m.userData.switches = { rockSpray }
  m.colorNode = c
  m.roughnessNode = mix(mix(float(0.95), float(0.3), wet), float(0.8), spray)
  m.specularColorNode = vec3(0.5)
  // 덩어리마다 면이 다른 쪽을 본다
  const tiltOf = (q: N): N => vec3(q.x.sub(0.5), q.y.sub(0.5).mul(0.7), q.x.mul(3).add(q.y.mul(5)).fract().sub(0.5))
  const lean = tiltOf(block).mul(1.5).add(tiltOf(chip).mul(close).mul(1.5)).mul(near.mul(ledge.oneMinus()))
  const facet = normalize(mix(normalView, flatView, near.mul(0.6)).add(cameraViewMatrix.mul(vec4(lean, 0)).xyz))
  const relief = strata.y.mul(0.16).add(thin.mul(0.05)).add(grain.mul(0.09)).add(joint.mul(0.05))
  m.normalNode = bump(relief.mul(near), facet, positionView)
  // 틈과 켜 밑은 하늘이 덜 보인다
  m.aoNode = mix(float(1), joint.mul(0.3).add(0.7).mul(max(grain, 0.35).mul(0.6).add(0.55)).min(1), near)
  applyCityLight(m, c)
  return m
}
