import { Vector3, Vector4, type Object3D } from 'three/webgpu'
import { fract, screenCoordinate, smoothstep, uniform, vec2, type N } from '../../../shared/tsl/tsl'

/** 나무 재질이 함께 읽는 값. 그림자를 그릴 때 cameraPosition은 해의 자리라서 눈의 자리를 따로 둔다. */
export const treeView = {
  eye: uniform(new Vector3()),
  time: uniform(0),
  frame: uniform(0),
}

/** 나무의 빛을 사진에 맞추는 값(2차) 한 벌 */
const lookOf = (sun: number, sky: number, seep: number, shadowReach: number, gloss: number, pale: number, gain: number) => ({
  /** 수관 속 어두움을 덜어 내는 몫(0~1). sun = 햇빛, sky = 하늘빛 */
  sun: uniform(sun),
  sky: uniform(sky),
  /** 잎을 비치는 빛 가운데 보는 방향과 상관없는 몫에 더하는 값 */
  seep: uniform(seep),
  /** 그림자를 읽는 자리를 해 쪽으로 미는 거리(m). 수관 겉의 잎이 제 그림자에 묻히지 않는다 */
  shadowReach: uniform(shadowReach),
  /** 잎 겉의 윤기(0~1). 그늘진 잎이 하늘을 비춰 푸른 기를 얻는다 */
  gloss: uniform(gloss),
  /** 잎 색의 채도를 덜어 내는 몫(0~1) */
  pale: uniform(pale),
  /** 잎 색의 밝기 배율(1이면 그대로) */
  gain: uniform(gain),
})

/**
 * 가로수와 홀로 선 나무의 값. 모두 0(gain은 1)이면 1차의 모습이다.
 * 윤기를 0.6으로 두면 그늘진 덤불이 하늘을 비춰 파랑이 초록보다 높아진다(중앙값 50, 103, 114).
 * 실험할 때는 __busan.features의 vegetation.look에서 바꾼다.
 */
export const streetLook = lookOf(0.6, 0.85, 0.5, 3, 0.18, 0.38, 1.15)

/**
 * 숲 나무의 값. 숲은 이웃 나무가 옆을 막아 속이 어둡고, 투과를 크게 잡으면 역광의 산비탈이 노랗게 뜬다.
 * 태종대 비탈의 사진은 평균 (54, 66, 48), 휘도의 25% 값 25, 중앙값 55다. 전의 값(하늘빛 0.36, 밝기 1.08)은 25% 값 61, 중앙값 85로
 * 그늘까지 밝은 연두라 나무 낱개가 꽃양배추처럼 떠 보였다. 속을 어둡게, 잎은 짙게 둔다. 윤기를 크게 두면 그늘진 솔이 하늘을 비춰 남색이 된다
 */
export const forestLook = lookOf(0.14, 0.1, 0.05, 1.5, 0.15, 0.4, 0.66)

/** 그리기 하나가 맡는 거리: 이 거리부터(너비), 이 거리까지(너비). m */
export const span = (from: number, fromBand: number, to: number, toBand: number) => new Vector4(from, fromBand, to, toBand)

/** 메시마다 다른 거리. shape는 화면에 그릴 때, cast는 그림자를 드리울 때 */
export interface TreeRange {
  shape: Vector4
  cast: Vector4
}

const ofObject = (key: keyof TreeRange): N =>
  uniform(new Vector4()).onObjectUpdate(({ object }: { object: Object3D }) => (object.userData.range as TreeRange)[key])

export const shapeRange = () => ofObject('shape')
export const castRange = () => ofObject('cast')

/** 두 단계가 겹치는 거리에서 한쪽이 그린 화소를 다른 쪽이 비우도록, 같은 잡음과 비교할 두 문턱을 낸다. */
export const thresholds = (d: N, r: N) => ({
  lo: smoothstep(r.x.sub(r.y), r.x.add(r.y), d).oneMinus(),
  hi: smoothstep(r.z.sub(r.w), r.z.add(r.w), d).oneMinus(),
})

/** 화면에 고르게 흩어진 0~1 잡음. 프레임마다 옮겨 시간 누적이 부드러운 겹침으로 바꾼다. */
export const screenNoise = (shift = 0): N =>
  fract(fract(screenCoordinate.xy.add(treeView.frame.mul(5.588238).add(shift)).dot(vec2(0.06711056, 0.00583715))).mul(52.9829189))
