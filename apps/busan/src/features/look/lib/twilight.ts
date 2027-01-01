import { Vector3 } from 'three/webgpu'

/**
 * 해가 진 뒤의 하늘. 원본의 하늘 모형은 해가 지평선 아래로 내려가면 동쪽에도 서쪽과 같은 붉은 띠를 그리고
 * 남북의 붉은빛은 0으로 잘라, 구운 그림을 그대로 쓰면 파란 하늘 밑에 자줏빛이 깔린다.
 * 기준 렌더가 없는 시간대라 관찰되는 모습(서쪽 잔광, 동쪽의 지구 그림자와 분홍 띠, 짙푸른 천정)을 식으로 그린다. 값은 모두 연출이다.
 */
export type Dark = 'dusk' | 'night'
export type Rgb = [number, number, number]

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

/** 해질녘의 노출(스톱)과 보이는 하늘에 곱하는 배율. 아래의 보이는 하늘은 이 둘을 곱한 뒤의 값으로 색을 정했다. time-looks.ts의 해질녘이 이 값을 쓴다 */
export const DUSK_VIEW = { exposure: 7.2, sky: 0.65 } as const
const SHOWN = 1 / (DUSK_VIEW.sky * 2 ** DUSK_VIEW.exposure)

/**
 * 해질녘에 눈에 보이는 하늘(과 반사, 수평선의 공기). 조명용(dusk)과 따로 둔다.
 * 조명용 하늘을 그대로 보이면 해질녘의 노출에서 서쪽이 하얗게 넘쳐 노을이 살구색 얼룩이 된다. 색 보정 표는 밝은 색의 채도를 빼므로,
 * 노을은 밝기를 낮게 두고 색을 짙게 준다: 서쪽 지평선의 주황과 살구빛, 그 위의 거의 흰 하늘, 옆 하늘의 연보라 띠와 옅은 하늘빛, 동쪽의 지구 그림자.
 * 장산에서 찍은 해질녘 사진(aerial_20)의 고도마다의 색에 맞췄다. 값은 노출을 곱한 뒤의 장면값으로 적고 끝에 노출로 나눈다.
 */
const duskSeen: Paint = (e, w) => {
  // 천정의 파랑에서 아래로 갈수록 옅은 하늘빛으로
  let c = mix([0.07, 0.17, 0.42], [0.25, 0.42, 0.56], Math.exp(-e / 26))
  // 해가 진 쪽의 높은 하늘은 거의 흰빛이다
  c = mix(c, [0.66, 0.67, 0.66], w ** 4 * Math.exp(-((e / 30) ** 2)))
  // 방위의 지수는 수평선 공기의 세 항(threeTerms: w와 w^5)으로 옆 하늘까지 맞게 골랐다(어긋남 14% 안)
  const east = (1 - w) ** 2
  // 노을의 띠: 옆 하늘은 연보라, 해가 진 쪽으로 갈수록 살구빛과 주황
  c = mix(c, [0.4, 0.28, 0.36], 0.75 * bell(e, 5, 3) * (1 - east))
  c = mix(c, [0.8, 0.4, 0.36], w ** 5 * Math.exp(-((e / 6.5) ** 2)))
  c = mix(c, [0.94, 0.33, 0.13], w ** 10 * bell(e, 2.4, 3))
  c = mix(c, [0.36, 0.25, 0.36], east * 0.6 * bell(e, 9, 4.5))
  // 지평선 가까이의 공기는 해가 진 쪽에서도 푸른 회색이 섞인다
  const haze = 0.85 * Math.exp(-((e / 3.2) ** 2))
  c = mix(c, [0.1, 0.16, 0.34], haze * (1 - w ** 5))
  return [c[0] * SHOWN, c[1] * SHOWN, c[2] * SHOWN]
}

const night: Paint = (e, w) => {
  let c = mix([0.00004, 0.000072, 0.000165], [0.000068, 0.000112, 0.000225], Math.exp(-e / 30))
  c = mix(c, [0.000135, 0.000178, 0.000285], 0.9 * Math.exp(-e / 9))
  // 박명의 끝이 서쪽에 아주 옅게 남는다
  return add(c, [0.00005, 0.000045, 0.00005], w ** 4 * Math.exp(-e / 10))
}

/** 조명용 하늘(하늘빛)과 눈에 보이는 하늘 */
const PAINT: Record<'light' | 'seen', Record<Dark, Paint>> = { light: { dusk, night }, seen: { dusk: duskSeen, night } }

const westness = (d: Vector3) => {
  const r = Math.hypot(d.x, d.z)
  return r < 1e-5 ? 0.5 : Math.min(1, Math.max(0, ((d.x * WEST[0] + d.z * WEST[1]) / r) * 0.5 + 0.5))
}

/** 등장방형 그림(아래 행부터)을 채운다. 지평선 아래는 지평선의 색을 잇는다. which = 조명용(light)인지 눈에 보이는 하늘(seen)인지 */
export const paintSky = (time: Dark, w: number, h: number, put: (i: number, c: Rgb) => void, which: 'light' | 'seen' = 'seen') => {
  const paint = PAINT[which][time]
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

/**
 * 수평선 쪽 공기의 색. 하늘의 맨 아랫단(고도 0.3도)을 동쪽 + 옆 + 서쪽 잔광의 세 항으로 나눈 것이라
 * 해무에 다 잠긴 바다 끝과 그 위의 하늘이 같은 색이 된다. 2.5도에서 뽑으면 그 아래로 짙어지는 해질녘 하늘보다 바다 끝이 밝아 수평선에 금이 간다.
 */
export const horizonAir = (time: Dark) => threeTerms((w) => PAINT.seen[time](0.3, w))

/**
 * 방위에 따라 달라지는 색을 세 항으로 나눈다: far + side * w + glow * w^5 (w = 해 쪽 1, 반대쪽 0).
 * w = 0, 0.5, 1에서 값이 맞도록 푼다. 셰이더가 방위마다 그림을 읽지 않고 이 식으로 수평선의 색을 낸다.
 */
export const threeTerms = (at: (w: number) => Rgb) => {
  const far = at(0)
  const mid = at(0.5)
  const near = at(1)
  // 해 쪽이 옆보다 어두운 색(노을 쪽의 파랑)은 이 항이 음수다. 그때의 식은 위로 볼록해 양 끝(하늘의 두 색)보다 내려가지 않으므로 음수의 빛이 되지 않는다
  const glow = far.map((v, i) => (near[i] - 2 * mid[i] + v) / (1 - 2 * 0.5 ** 5)) as Rgb
  const side = far.map((v, i) => near[i] - v - glow[i]) as Rgb
  return { far, side, glow }
}
