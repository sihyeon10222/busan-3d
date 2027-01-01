import type { Room } from '../../../shared/lib/feature'

/** 울림의 성격. absorb = 면이 소리를 먹는 몫의 평균, high = 높은 소리의 울림이 낮은 소리에 견주어 짧은 정도, flutter = 마주 본 벽 사이를 오가는 메아리(m, 벽 사이) */
interface Character {
  absorb: number
  high: number
  flutter?: number
}
const CHARACTERS = {
  /** 마룻바닥의 큰 체육관 */
  court: { absorb: 0.17, high: 0.5 },
  /** 객석의 천과 사람이 소리를 먹는 강당 */
  auditorium: { absorb: 0.22, high: 0.5 },
  corridor: { absorb: 0.11, high: 0.6, flutter: 2.4 },
  /** 돌바닥에 맨 벽인 계단실 */
  stair: { absorb: 0.075, high: 0.65, flutter: 2.9 },
  /** 타일을 두른 화장실과 세탁실 */
  tiled: { absorb: 0.085, high: 0.8 },
  /** 맨바닥에 물건이 적은 방 */
  hard: { absorb: 0.13, high: 0.6 },
  /** 흡음 천장판이 있는 보통 방 */
  plain: { absorb: 0.21, high: 0.55 },
  /** 침구와 천 가구가 있는 방 */
  soft: { absorb: 0.27, high: 0.45 },
  /** 카펫과 책이 소리를 먹는 방 */
  dry: { absorb: 0.48, high: 0.35 },
  bus: { absorb: 0.4, high: 0.4 },
} satisfies Record<string, Character>
export type RoomClass = keyof typeof CHARACTERS

const CLASS: Record<string, RoomClass> = {
  court: 'court',
  auditorium: 'auditorium',
  corridor: 'corridor',
  stair: 'stair',
  wc_m: 'tiled',
  wc_f: 'tiled',
  laundry: 'tiled',
  locker: 'tiled',
  cafeteria: 'hard',
  storage: 'hard',
  workshop: 'hard',
  fitness: 'hard',
  dorm: 'soft',
  lounge: 'soft',
  club: 'soft',
  meeting: 'dry',
  reading: 'dry',
  stacks: 'dry',
  archive: 'dry',
  bus: 'bus',
}
export const roomClass = (kind: string): RoomClass => CLASS[kind] ?? 'plain'

export interface Acoustics {
  /** 같은 값이면 같은 울림을 쓴다 */
  key: string
  kind: RoomClass
  /** 소리가 60dB 잦아드는 시간(초) */
  rt60: number
  high: number
  /** 첫 반사가 돌아오기까지(초) */
  delay: number
  flutter?: number
  /** 울림의 세기. 손 닿는 거리에서 난 소리의 직접음이 1일 때 */
  wet: number
}

const SOUND = 343

/**
 * 방의 울림을 부피와 쓰임에서 정한다. 잔향 시간은 세이빈의 식 0.161 V / (S a + 4 m V)이고, 방마다 새로 만들지 않게 부피를 반 옥타브로 묶는다.
 * 울림의 세기도 식(직접음과 울림의 비)에서 나오지만, 그대로 쓰면 작은 방이 목욕탕처럼 들려 셋에 하나쯤으로 줄였다(들어 보고 정한 값이 아니다).
 */
export const acousticsOf = (room: Room): Acoustics => {
  const kind = roomClass(room.kind)
  const c: Character = CHARACTERS[kind]
  const step = Math.round(Math.log2(Math.max(8, room.area * room.height)) * 2)
  const volume = 2 ** (step / 2)
  const height = Math.max(2, room.height)
  const area = volume / height
  // 복도와 계단실은 길쭉해 같은 넓이라도 벽이 많다
  const around = (kind === 'corridor' ? 9 : 4.3) * Math.sqrt(area)
  const surface = 2 * area + around * height
  const rt60 = Math.min(3.2, Math.max(0.15, (0.161 * volume) / (surface * c.absorb + 4 * 0.0008 * volume)))
  const R = (surface * c.absorb) / (1 - c.absorb)
  const wet = Math.min(0.75, Math.max(0.16, 0.33 * Math.sqrt((16 * Math.PI * 1.6 ** 2) / R)))
  return {
    key: `${kind}-${step}-${Math.round(height)}`,
    kind,
    rt60,
    high: c.high,
    delay: Math.min(0.045, (4 * volume) / surface / SOUND),
    flutter: c.flutter,
    wet,
  }
}

/** 울림(임펄스 응답)을 만든다: 세 대역이 저마다의 빠르기로 잦아드는 잡음에 첫 반사와 마주 본 벽의 메아리를 얹는다. 좌우가 달라 넓게 들린다 */
export const impulse = (a: Acoustics, rate: number, rand: () => number): [Float32Array, Float32Array] => {
  const n = Math.ceil(rate * (a.delay + a.rt60 * 1.15))
  const from = Math.floor(rate * a.delay)
  const side = () => {
    const d = new Float32Array(n)
    const decay = (t60: number) => Math.exp(-6.9078 / (t60 * rate))
    const [k0, k1, k2] = [decay(a.rt60 * 1.1), decay(a.rt60), decay(a.rt60 * a.high)]
    const [f0, f1] = [350, 2600].map((f) => 1 - Math.exp((-2 * Math.PI * f) / rate))
    let [e0, e1, e2, low, mid] = [1, 1, 1, 0, 0]
    for (let i = from; i < n; i++) {
      const w = rand() * 2 - 1
      low += (w - low) * f0
      mid += (w - mid) * f1
      // 첫머리는 서서히 촘촘해지고, 끝은 0으로 닿는다
      const edge = Math.min(1, (i - from) / (0.004 * rate)) * Math.min(1, (n - i) / (0.02 * rate))
      d[i] = (low * e0 * 1.6 + (mid - low) * e1 + (w - mid) * e2) * edge
      e0 *= k0
      e1 *= k1
      e2 *= k2
    }
    // 가까운 벽에서 처음 돌아오는 반사 몇 개
    for (let k = 0; k < 5; k++)
      d[Math.min(n - 1, Math.floor(from * (0.55 + 0.45 * rand()) + rand() * 0.012 * rate))] += (rand() < 0.5 ? -1 : 1) * (0.9 - k * 0.12)
    return d
  }
  const out: [Float32Array, Float32Array] = [side(), side()]
  if (a.flutter) {
    // 좌우의 벽에 번갈아 부딪히므로 한 번은 왼쪽, 한 번은 오른쪽에서 크다
    const every = (a.flutter / SOUND) * rate
    for (let k = 1; k * every < n; k++) {
      const g = 1.1 * 10 ** ((-3 * k * every) / (rate * a.rt60 * 0.7))
      if (g < 0.002) break
      const i = Math.floor(k * every)
      out[k % 2][i] += g
      out[1 - (k % 2)][i] += g * 0.35
    }
  }
  // 울림이 길든 짧든 실린 힘은 같게 한다. 세기는 wet이 정한다
  for (const d of out) {
    let sum = 0
    for (const v of d) sum += v * v
    const g = 1 / Math.sqrt(sum || 1)
    for (let i = 0; i < n; i++) d[i] *= g
  }
  return out
}

/** 임펄스 응답에서 잔향 시간을 잰다: 뒤에서부터 쌓은 힘이 -5dB에서 -25dB로 떨어지는 기울기를 60dB로 늘린다 */
export const measureDecay = (d: ArrayLike<number>, rate: number) => {
  const e = new Float64Array(d.length + 1)
  for (let i = d.length - 1; i >= 0; i--) e[i] = e[i + 1] + d[i] * d[i]
  const at = (db: number) => {
    const want = e[0] * 10 ** (db / 10)
    let i = 0
    while (i < d.length && e[i] > want) i++
    return i / rate
  }
  return (at(-25) - at(-5)) * 3
}
