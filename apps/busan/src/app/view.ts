import { Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import type { PlaceLook } from '../features/look'
import { fromQuaternion, type Pose } from '../features/tour'

/** 장소 하나. 카메라의 자리와 방향, 그 자리의 노출 */
export interface View extends PlaceLook {
  id: string
  name: string
  group: string
  /** 장소 창의 둘째 줄과 도착 자막에 쓰는 설명("어디서 어느 쪽"). 화면 문구(placeText)에 없는 장소가 쓴다 */
  line?: string
  /** 노출을 따로 맞추지 않은 장소. exposure는 맞춰 둔 장소들에서 받은 값이다(place-light.ts) */
  loose?: boolean
  /** loose인 장소에서 물려받은 노출에 더하는 양(스톱) */
  ev?: number
  pos: number[]
  right: number[]
  up: number[]
  back: number[]
  hfov: number
  aspect: number
  /** 정밀한 거리가 있어야 볼 만한 화각이면 그 구역의 이름 */
  zone?: string
}

/** views.json 한 줄. 원본 장면의 화각에는 노출이 적혀 있고, 도시 전역으로 넓힌 새 장소에는 없다 */
export type ViewRow = Omit<View, 'exposure' | 'loose'> & { exposure?: number }

export const triple = (a: number[]) => new Vector3(a[0], a[1], a[2])

export const viewQuaternion = (v: View) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(triple(v.right), triple(v.up), triple(v.back)))

export const viewPose = (v: View): Pose => ({ position: triple(v.pos), ...fromQuaternion(viewQuaternion(v)), hfov: v.hfov })
