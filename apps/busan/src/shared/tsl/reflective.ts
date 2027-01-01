import * as TSL from 'three/tsl'
import { cameraViewMatrix, float, mix, mrt, uniform, vec2, vec4, type N } from './tsl'
import { world } from './world'

const { normalViewGeometry, packNormalToOctahedral } = TSL as unknown as Record<string, N>

/**
 * 맑은 밤의 마른 바닥이 거리를 비추는 정도 [양, 거칠기]. 양은 화면 공간 반사에 곱한다.
 * 모든 포장이 한 가지로 또렷이 비추면 비 온 뒤처럼 보인다. 아스팔트는 흐리고 약하게, 닳은 바퀴 자국과 판석·대리석만 또렷하게 남긴다
 */
export const SHINE = { asphalt: [0.14, 0.6], track: [0.25, 0.48], block: [0.14, 0.55], slab: [0.32, 0.38] } as const
/** 위의 값을 쓰는 스위치. 0이면 모든 바닥이 0.35, 0.4로 비추던 전의 값이다 */
export const dryNight = uniform(1)
/** 밤에만 켜지는 바닥의 표시 값. of = 마른 바닥의 양과 거칠기 */
export const shineAtNight = (amount: N | number, rough: N | number): [N, N] => [
  world.night.mul(mix(float(0.35), float(amount), dryNight)),
  mix(float(0.4), float(rough), dryNight),
]

/**
 * 이 재질의 화소가 화면 공간 반사를 받게 한다(material.mrtNode에 넣는다). amount = 비추는 양(0~1), rough = 거칠기.
 * 물막은 바탕의 잔요철을 덮으므로 법선은 형상의 것을 적는다. 반사가 꺼진 구성에서는 받을 그림판이 없어 무시된다.
 */
export const reflective = (amount: N, rough: N): N => mrt({ surface: vec2(amount, rough), normal: packNormalToOctahedral(normalViewGeometry) })

/**
 * 길바닥 위에 겹쳐 그리는 반투명한 빛이 밑의 노면과 같은 표시를 적게 한다. three는 반투명 재질도 색 말고는 섞지 않고 덮어쓰므로,
 * 적지 않으면(기본 0) 빛이 얹힌 자리에서 화면 공간 반사가 통째로 꺼진다
 */
export const overRoad = (amount: N, rough: N): N =>
  mrt({ surface: vec2(amount, rough), normal: packNormalToOctahedral(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize()) })
