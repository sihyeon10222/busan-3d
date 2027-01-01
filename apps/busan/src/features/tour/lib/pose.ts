import { MathUtils, Quaternion, Vector3 } from 'three/webgpu'

/** 카메라 한 자세. 각은 라디안이고 yaw는 three 기준(북이 0, 서쪽으로 돌면 +)이다. */
export interface Pose {
  position: Vector3
  yaw: number
  pitch: number
  roll: number
  /** 가로 시야각(도) */
  hfov: number
}

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

export const forwardOf = (yaw: number, pitch: number) => new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

export const toQuaternion = (p: Pick<Pose, 'yaw' | 'pitch' | 'roll'>, out = new Quaternion()) =>
  out.setFromAxisAngle(Y, p.yaw).multiply(new Quaternion().setFromAxisAngle(X, p.pitch)).multiply(new Quaternion().setFromAxisAngle(Z, p.roll))

export const fromQuaternion = (q: Quaternion) => {
  const f = new Vector3(0, 0, -1).applyQuaternion(q)
  const yaw = Math.atan2(-f.x, -f.z)
  const pitch = Math.asin(MathUtils.clamp(f.y, -1, 1))
  // 기울기 없는 자세의 오른쪽 벡터와 견주어 롤을 되찾는다
  const right = new Vector3(1, 0, 0).applyQuaternion(q)
  const flat = toQuaternion({ yaw, pitch, roll: 0 })
  const local = right.applyQuaternion(flat.invert())
  return { yaw, pitch, roll: Math.atan2(local.y, local.x) }
}

/** 가까운 쪽으로 도는 각도 차이(-π~π). */
export const turn = (from: number, to: number) => {
  const d = (to - from) % (2 * Math.PI)
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d
}

export const smooth = (x: number, lo = 0, hi = 1) => {
  const t = MathUtils.clamp((x - lo) / (hi - lo), 0, 1)
  return t * t * (3 - 2 * t)
}
