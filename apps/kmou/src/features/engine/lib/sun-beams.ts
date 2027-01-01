import { Matrix4, type Texture } from 'three/webgpu'
import { float, ivec2, select, texture, uniform, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'

/** 그림자 그림 한 장과, 그것을 그린 때의 행렬 */
export interface BeamSource {
  map: Texture
  size: number
  matrix(): Matrix4 | null
  /** 그림이 덮는 거리(m) */
  far: number
  reversed: boolean
}

/**
 * 나무 사이로 드는 볕의 줄기: 시선을 따라 걸으며 그 자리의 공기가 볕을 받는지 그림자 그림에서 바로 읽는다.
 * 걸음이 적어도 자리를 화소와 프레임마다 흩고 시간 누적이 메운다. 반환: (볕이 든 몫, 잰 거리 m)
 */
export const sunBeams = (s: BeamSource, steps: number) => {
  const matrix = uniform(new Matrix4()).onRenderUpdate((_: unknown, self: { value: Matrix4 }) => {
    const m = s.matrix()
    if (m) self.value.copy(m)
  })
  const map = texture(s.map)
  return (eye: N, dir: N, len: N, jitter: N): N => {
    const reach = len.min(s.far).toVar()
    // 걸음마다 행렬을 다시 곱하지 않고 양 끝만 옮겨 그 사이를 잇는다(직교 투영이라 곧은 선은 곧게 남는다)
    const place = (p: N): N => {
      const q = matrix.mul(vec4(p, 1))
      return vec3(q.x, q.y.oneMinus(), q.z)
    }
    const a = place(eye).toVar()
    const b = place(eye.add(dir.mul(reach))).toVar()
    let sum: N = float(0)
    for (let i = 0; i < steps; i++) {
      const q = a.add(b.sub(a).mul(jitter.add(i).div(steps))).toVar()
      const z = map.load(ivec2(q.xy.mul(s.size).clamp(0, s.size - 1))).r
      const open = s.reversed ? q.z.greaterThanEqual(z) : q.z.lessThanEqual(z)
      const outside = q.x.lessThan(0).or(q.x.greaterThan(1)).or(q.y.lessThan(0)).or(q.y.greaterThan(1))
      sum = sum.add(select(open.or(outside), float(1), float(0)))
    }
    return vec2(sum.div(steps), reach)
  }
}
