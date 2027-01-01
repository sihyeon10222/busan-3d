import { Vector3, Vector4, type Object3D } from 'three/webgpu'
import { fract, screenCoordinate, smoothstep, uniform, vec2, vec3, type N } from '../../../shared/tsl/tsl'

/** 나무 재질이 함께 읽는 값. 그림자를 그릴 때 cameraPosition은 해의 자리라서 눈의 자리를 따로 둔다. */
export const treeView = {
  eye: uniform(new Vector3()),
  time: uniform(0),
  /** 앞 프레임의 time. 시간 누적이 흔들리는 잎의 앞 자리를 찾는다 */
  before: uniform(0),
  /** 바람의 세기. 움직임을 줄이라고 한 기기에서는 0 */
  wind: uniform(1),
  frame: uniform(0),
}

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

/** 단계를 고르는 거리. 모든 단계가 같은 점(땅 위 4m)에서 재야 겹치는 구간에서 한쪽이 비지 않는다 */
export const treeDistance = (at: N): N => treeView.eye.sub(at.add(vec3(0, 4, 0))).length()

/** 두 단계가 겹치는 거리에서 한쪽이 그린 화소를 다른 쪽이 비우도록, 같은 잡음과 비교할 두 문턱을 낸다. */
export const thresholds = (d: N, r: N) => ({
  lo: smoothstep(r.x.sub(r.y), r.x.add(r.y), d).oneMinus(),
  hi: smoothstep(r.z.sub(r.w), r.z.add(r.w), d).oneMinus(),
})

/** 화면에 고르게 흩어진 0~1 잡음. 프레임마다 옮겨 시간 누적이 부드러운 겹침으로 바꾼다. */
export const screenNoise = (shift = 0): N =>
  fract(fract(screenCoordinate.xy.add(treeView.frame.mul(5.588238).add(shift)).dot(vec2(0.06711056, 0.00583715))).mul(52.9829189))
