import { cos, sin, vec3, type N } from '../../../shared/tsl/tsl'
import { treeView } from './tree-view'

/** 바람이 부는 쪽(동, 남). 남서에서 분다 */
const DIR = [0.86, -0.5] as const

/** 바람의 결: 들판을 훑고 지나가는 큰 물결에 잔물결이 얹힌다. -0.4~1쯤 */
const gust = (at: N, t: N): N => {
  const along = at.x.mul(DIR[0]).add(at.z.mul(DIR[1]))
  return sin(t.mul(0.55).sub(along.mul(0.045)))
    .mul(0.45)
    .add(sin(t.mul(1.27).sub(along.mul(0.11)).add(at.z.mul(0.05))).mul(0.3))
    .add(0.25)
}

/** 줄기가 휘는 만큼. up = 땅에서 잰 높이(m). 그림 한 장으로 서는 먼 나무도 같은 식을 쓴다 */
export const lean = (at: N, up: N, t: N): N => {
  const b = up.max(0).div(9).pow(1.8).mul(gust(at, t)).mul(0.11).mul(treeView.wind)
  return vec3(b.mul(DIR[0]), 0, b.mul(DIR[1]))
}

/**
 * 가까운 나무의 흔들림: 줄기가 휘고, 큰 가지가 저마다의 박자로 오르내리고, 잎이 떤다.
 * at = 나무의 자리, up = 땅에서 잰 높이, phase = 가지의 박자(0~1), sway = 가지가 흔들리는 정도, flutter = 잎이 떠는 정도, seed = 잎마다 다른 값
 */
export const windAt = (at: N, up: N, phase: N, sway: N, flutter: N, seed: N, t: N): N => {
  const g = gust(at, t).toVar()
  const p = phase.mul(6.283).add(at.x.mul(0.7)).add(at.z.mul(0.4)).toVar()
  const w = sway.mul(treeView.wind).toVar()
  const heave = sin(t.mul(1.5).add(p)).mul(g.mul(0.5).add(0.35))
  const yaw = cos(t.mul(1.13).add(p.mul(1.7))).mul(g.mul(0.4).add(0.25))
  const branch = vec3(yaw.mul(0.07).add(g.mul(0.05 * DIR[0])), heave.mul(0.06), yaw.mul(-0.05).add(g.mul(0.05 * DIR[1]))).mul(w)
  const f = flutter.mul(treeView.wind).mul(g.mul(0.012).add(0.007))
  const q = seed.mul(40).add(p)
  const leaf = vec3(sin(t.mul(5.3).add(q)), sin(t.mul(6.7).add(q.mul(1.3))), cos(t.mul(4.9).add(q.mul(0.7)))).mul(f)
  return lean(at, up, t).add(branch).add(leaf)
}
