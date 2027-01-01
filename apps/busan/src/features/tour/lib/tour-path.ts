import { MathUtils, Vector3 } from 'three/webgpu'
import type { Pose } from './pose'

/** scripts/film/flight.py가 만든 비행 경로. 한 줄 = [x, y, z, 방위(북 0, 시계 방향), 상하각, 기울기, 노출 보정] */
export interface TourData {
  fps: number
  hfov: number
  /** 한 바퀴에 쓰는 시간(초). 구간을 더한 경로는 원래 구간의 빠르기가 그대로이도록 늘린 값을 적어 온다. 없으면 210초 */
  seconds?: number
  parts: { name: string; first: number; last: number }[]
  frames: number[][]
}

export interface TourPart {
  name: string
  /** 구간이 시작하고 끝나는 시각(초) */
  start: number
  end: number
}

export interface TourPose extends Pose {
  /** 노출 보정(스톱) */
  ev: number
}

/** 구간 사이에서 평균 속도의 몇 배까지 느려지는가. 1이면 이어 달리고 0이면 멈춘다. */
const JOIN = 0.55

/**
 * 원래 비행은 초속 135~600m라 둘러볼 틈이 없다. 자리와 시선은 그대로 두고 시간만 다시 나눈다.
 * 긴 구간이 지루하지 않게 시간은 길이의 0.7제곱에 비례해 나누고, 구간의 이음매에서 느려졌다가 가운데서 빨라진다.
 */
export class TourPath {
  readonly parts: TourPart[]
  readonly duration: number
  private at: number[] = [0]
  private speed: number[]

  constructor(
    private data: TourData,
    seconds = data.seconds ?? 210,
  ) {
    const f = data.frames
    for (let i = 1; i < f.length; i++) this.at.push(this.at[i - 1] + Math.hypot(f[i][0] - f[i - 1][0], f[i][1] - f[i - 1][1], f[i][2] - f[i - 1][2]))
    const length = data.parts.map((p) => this.at[p.last] - this.at[p.first])
    const weight = length.map((l) => l ** 0.7)
    const sum = weight.reduce((a, b) => a + b, 0)
    let t = 0
    this.parts = data.parts.map((p, i) => {
      const start = t
      t += (seconds * weight[i]) / sum
      return { name: p.name, start, end: t }
    })
    this.duration = t
    const mean = this.parts.map((p, i) => length[i] / (p.end - p.start))
    this.speed = [0, ...mean.slice(1).map((v, i) => Math.min(v, mean[i]) * JOIN), 0]
  }

  partAt(time: number) {
    const i = this.parts.findIndex((p) => time < p.end)
    return i < 0 ? this.parts.length - 1 : i
  }

  /** 시각 -> 경로를 따라간 거리(m). 이음매에서도 속도가 이어지는 3차 에르미트. */
  distanceAt(time: number) {
    const t = MathUtils.clamp(time, 0, this.duration)
    const i = this.partAt(t)
    const { start, end } = this.parts[i]
    const T = end - start
    const k = MathUtils.clamp((t - start) / T, 0, 1)
    const a = this.at[this.data.parts[i].first]
    const L = this.at[this.data.parts[i].last] - a
    const k2 = k * k
    const k3 = k2 * k
    return a + (k3 - 2 * k2 + k) * T * this.speed[i] + (3 * k2 - 2 * k3) * L + (k3 - k2) * T * this.speed[i + 1]
  }

  /** 거리 -> 프레임 번호(소수). */
  private frameAt(d: number) {
    const s = this.at
    let lo = 0
    let hi = s.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (s[m] <= d) lo = m
      else hi = m
    }
    const h = s[hi] - s[lo]
    const k = h > 0 ? MathUtils.clamp((d - s[lo]) / h, 0, 1) : 0
    // 이웃 간격이 조금씩 달라 직선으로 이으면 0.25초마다 속도가 꺾인다
    const slope = (i: number) => (i <= 0 || i >= s.length - 1 ? 1 / h : 2 / (s[i + 1] - s[i - 1]))
    const k2 = k * k
    const k3 = k2 * k
    return lo + (k3 - 2 * k2 + k) * h * slope(lo) + (3 * k2 - 2 * k3) + (k3 - k2) * h * slope(hi)
  }

  poseAt(time: number): TourPose {
    const u = this.frameAt(this.distanceAt(time))
    const f = this.data.frames
    const i = Math.min(f.length - 2, Math.max(0, Math.floor(u)))
    const k = u - i
    const rows = [f[Math.max(0, i - 1)], f[i], f[i + 1], f[Math.min(f.length - 1, i + 2)]]
    const v = (c: number) => {
      const [a, b, d, e] = rows.map((r) => r[c])
      return b + 0.5 * k * (d - a + k * (2 * a - 5 * b + 4 * d - e + k * (3 * (b - d) + e - a)))
    }
    const rad = Math.PI / 180
    return { position: new Vector3(v(0), v(1), v(2)), yaw: -v(3) * rad, pitch: v(4) * rad, roll: -v(5) * rad, ev: v(6), hfov: this.data.hfov }
  }
}
