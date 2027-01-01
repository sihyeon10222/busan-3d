import { Vector2 } from 'three/webgpu'
import { exp, max, saturate, smoothstep, uniform, vec2, type N } from './tsl'

/**
 * 뭉게구름이 어디에 떠 있는지. 하늘에 그리는 구름(look 기능)과 땅·바다에 지는 그늘이 같은 식을 읽어야 구름과 그늘이 함께 움직인다.
 * 모든 재질이 이미 묶어 둔 잡음 그림만 읽으므로 화소 단계의 표본기가 늘지 않는다.
 */
export const cloud = {
  /** 이보다 잡음이 큰 자리에 구름이 있다(coverThreshold). 처음에는 구름이 없다 */
  from: uniform(2),
  /** 구름 밑의 높이(m)와 가장 높은 구름의 두께(m) */
  base: uniform(1350),
  tall: uniform(1200),
  /** 바람에 흘러간 거리(m, 동·남) */
  drift: uniform(new Vector2()),
  /** 그늘의 짙기(0~1) */
  shade: uniform(0),
}

/** 두 겹의 주기(m). 서로 맞지 않는 각도와 주기라 60km 안에서 되풀이가 보이지 않는다 */
const CLUMP = { period: 15300, angle: 0.52 }
const HERD = { period: 37000, angle: -0.93 }
/** 섞은 잡음의 표준편차. 문턱을 덮는 비율에서 구할 때 쓴다 */
const SPREAD = 0.115
/** 구름 가장자리(0)에서 한가운데(1)까지의 잡음 폭 */
const RISE = 0.2

/** 정규분포의 위쪽 꼬리가 share가 되는 자리(표준편차의 배수). 문턱을 정하는 데는 이 어림으로 충분하다 */
export const upperTail = (share: number) => {
  const q = Math.min(0.999, Math.max(0.001, share))
  const t = Math.sqrt(-2 * Math.log(Math.min(q, 1 - q)))
  const z = t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t)
  return q < 0.5 ? z : -z
}

/** 덮는 비율이 share가 되는 잡음의 문턱. 0이면 구름이 없다 */
export const coverThreshold = (share: number) => (share > 0 ? 0.5 + SPREAD * upperTail(share) : 2)

/** 바람을 따라 움직이는 좌표 p(동, 남, m)의 구름 두께 0~1. noise = 이음매 없는 잡음 그림(world의 maps.noise), from = 문턱 */
export const cloudAmount = (noise: N, p: N, from: N): N => {
  const turned = ({ period, angle }: { period: number; angle: number }) =>
    vec2(p.x.mul(Math.cos(angle)).sub(p.y.mul(Math.sin(angle))), p.x.mul(Math.sin(angle)).add(p.y.mul(Math.cos(angle)))).div(period)
  const n = noise
    .sample(turned(CLUMP))
    .level(0)
    .z.mul(0.68)
    .add(noise.sample(turned(HERD)).level(0).x.mul(0.32))
  return saturate(n.sub(from).div(RISE))
}

/** 그 자리에 드는 햇빛의 몫(0~1). 해 쪽으로 구름 높이까지 올라간 자리를 읽는다. 낮은 해는 구름을 옆으로 길게 지나므로 옅게만 건다 */
export const cloudShade = (noise: N, p: N, sun: N): N => {
  const up = max(cloud.base.add(cloud.tall.mul(0.3)).sub(p.y), 0)
  const q = p.xz.add(sun.xz.mul(up.div(sun.y.max(0.12))))
  // 가장자리는 해의 크기와 흩어진 빛 때문에 100m 안팎에 걸쳐 풀린다. 더 넓게 풀면 그늘이 지나가는 줄 모른다.
  // 하늘에 그리는 구름은 얇은 가장자리(두께 0.05 아래)가 잔결에 깎여 사라지므로 그늘도 그 안쪽에서 시작한다
  return exp(smoothstep(0.05, 0.24, cloudAmount(noise, q.sub(cloud.drift), cloud.from)).mul(-2.6))
    .oneMinus()
    .mul(cloud.shade)
    .oneMinus()
}
