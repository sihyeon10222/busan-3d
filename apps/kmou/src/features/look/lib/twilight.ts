import { Vector3 } from 'three/webgpu'

/**
 * 해가 진 뒤의 하늘. 원본의 하늘 모형은 해가 지평선 아래로 내려가면 동쪽에도 서쪽과 같은 붉은 띠를 그리고
 * 남북의 붉은빛은 0으로 잘라, 구운 그림을 그대로 쓰면 파란 하늘 밑에 자줏빛이 깔린다.
 * 기준 렌더가 없는 시간대라 관찰되는 모습(서쪽 잔광, 동쪽의 지구 그림자와 분홍 띠, 짙푸른 천정)을 식으로 그린다. 값은 모두 연출이다.
 */
export type Dark = 'dusk' | 'night'
type Rgb = [number, number, number]

/** 해가 진 방위(동, 남). 10월 초의 해질녘(방위 268도)에 맞춘다 */
export const WEST: [number, number] = [-0.9994, 0.035]

/** 고도(도)와 서쪽을 1, 동쪽을 0으로 본 방위 -> 선형 휘도 */
type Paint = (e: number, w: number) => Rgb

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
const add = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const bell = (x: number, at: number, width: number) => Math.exp(-(((x - at) / width) ** 2))

const dusk: Paint = (e, w) => {
  // 천정의 짙은 파랑에서 지평선의 흐린 파랑까지
  let c = mix([0.0005, 0.00145, 0.0049], [0.0011, 0.0027, 0.0069], Math.exp(-e / 26))
  c = mix(c, [0.0031, 0.0048, 0.0085], 0.85 * Math.exp(-e / 8))
  // 동쪽: 지평선에 깔린 지구 그림자와 그 위의 옅은 분홍 띠
  const east = (1 - w) ** 1.6
  c = mix(c, [0.0013, 0.0027, 0.0063], east * 0.8 * Math.exp(-((e / 7) ** 2)))
  c = add(c, [0.0014, 0.0005, 0.0003], east * bell(e, 10, 5))
  // 서쪽 낮은 하늘에서는 먼 길을 온 빛에 푸른빛이 남지 않는다
  const low = w ** 4 * Math.exp(-e / 9)
  c = [c[0], c[1] * (1 - 0.15 * low), c[2] * (1 - 0.52 * low)]
  // 서쪽: 해가 진 자리의 주황, 그 위의 살구빛, 넓게 번진 옅은 빛
  c = add(c, [0.021, 0.008, 0.0012], w ** 9 * Math.exp(-e / 3.4))
  c = add(c, [0.0068, 0.0032, 0.0011], w ** 5 * Math.exp(-e / 8.5))
  return add(c, [0.0017, 0.0011, 0.0008], w ** 3 * Math.exp(-e / 19))
}

const night: Paint = (e, w) => {
  let c = mix([0.00004, 0.000072, 0.000165], [0.000068, 0.000112, 0.000225], Math.exp(-e / 30))
  c = mix(c, [0.000135, 0.000178, 0.000285], 0.9 * Math.exp(-e / 9))
  // 박명의 끝이 서쪽에 아주 옅게 남는다
  return add(c, [0.00005, 0.000045, 0.00005], w ** 4 * Math.exp(-e / 10))
}

const PAINT: Record<Dark, Paint> = { dusk, night }

const westness = (d: Vector3) => {
  const r = Math.hypot(d.x, d.z)
  return r < 1e-5 ? 0.5 : Math.min(1, Math.max(0, ((d.x * WEST[0] + d.z * WEST[1]) / r) * 0.5 + 0.5))
}

/** 등장방형 그림(아래 행부터)을 채운다. 지평선 아래는 지평선의 색을 잇는다. */
export const paintSky = (time: Dark, w: number, h: number, put: (i: number, c: Rgb) => void) => {
  const paint = PAINT[time]
  const d = new Vector3()
  const side = Array.from({ length: w }, (_, i) => {
    const a = ((i + 0.5) / w - 0.5) * 2 * Math.PI
    return westness(d.set(Math.cos(a), 0, Math.sin(a)))
  })
  for (let j = 0; j < h; j++) {
    const e = Math.max(0, ((j + 0.5) / h - 0.5) * 180)
    for (let i = 0; i < w; i++) put(j * w + i, paint(e, side[i]))
  }
}
