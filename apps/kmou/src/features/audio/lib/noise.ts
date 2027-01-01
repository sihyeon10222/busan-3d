/** 바탕 소리의 재료. 모두 고리로 되풀이하므로 끝과 처음이 이어지게 만든다(틈이 나면 되풀이마다 딱 소리가 난다). */

/** 씨앗을 주면 늘 같은 수열을 내는 0~1 난수. 시험이 같은 소리를 다시 만들 수 있게 한다 */
export const seeded = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 평균을 빼고 가장 큰 값을 peak에 맞춘다. 평균이 남으면 소리를 켜고 끌 때 스피커가 툭 친다 */
const level = (d: Float32Array, peak: number) => {
  let mean = 0
  for (const v of d) mean += v
  mean /= d.length
  let top = 1e-9
  for (let i = 0; i < d.length; i++) top = Math.max(top, Math.abs((d[i] -= mean)))
  for (let i = 0; i < d.length; i++) d[i] *= peak / top
  return d
}

export const whiteLoop = (n: number, rand: () => number) => {
  const d = new Float32Array(n)
  for (let i = 0; i < n; i++) d[i] = rand() * 2 - 1
  return level(d, 1)
}

/** 낮은 쪽이 센 잡음. 같은 잡음을 두 바퀴 거르면 둘째 바퀴는 끝과 처음이 이어진다 */
export const brownLoop = (n: number, rand: () => number) => {
  const w = whiteLoop(n, rand)
  const d = new Float32Array(n)
  let v = 0
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) d[i] = v = (v + 0.02 * w[i]) / 1.02
  return level(d, 1)
}

/** 작은 알갱이를 고리 위에 흩뿌린다. 끝을 넘는 알갱이는 처음으로 이어진다 */
const scatter = (n: number, count: number, rand: () => number, grain: (put: (i: number, v: number) => void) => void) => {
  const d = new Float32Array(n)
  for (let k = 0; k < count; k++) {
    const at = Math.floor(rand() * n)
    grain((i, v) => (d[(at + i) % n] += v))
  }
  return d
}

/** 잎이 서로 스치는 소리: 짧은 잡음 알갱이가 촘촘히 겹친 것. 고른 잡음보다 자잘하게 바스락거린다 */
export const leafLoop = (rate: number, seconds: number, rand: () => number) =>
  level(
    scatter(Math.floor(rate * seconds), Math.floor(seconds * 420), rand, (put) => {
      const len = Math.floor(rate * (0.004 + rand() * 0.03))
      const gain = rand() ** 3
      let low = 0
      for (let i = 0; i < len; i++) {
        const w = rand() * 2 - 1
        low += (w - low) * 0.35
        const e = Math.sin((Math.PI * i) / len)
        put(i, (w - low) * e * e * gain)
      }
    }),
    0.9,
  )

/** 천이 바람에 펄럭이는 소리: 고르지 않은 간격으로 툭툭 치는 낮은 잡음과 끝의 채찍질 */
export const flagLoop = (rate: number, seconds: number, rand: () => number) => {
  const n = Math.floor(rate * seconds)
  const d = new Float32Array(n)
  for (let t = 0; t < seconds; t += 0.09 + rand() * 0.17) {
    const at = Math.floor(t * rate)
    const gain = 0.35 + rand() * 0.65
    const len = Math.floor(rate * (0.05 + rand() * 0.06))
    let low = 0
    for (let i = 0; i < len; i++) {
      const w = rand() * 2 - 1
      low += (w - low) * 0.09
      const e = Math.sin(Math.PI * Math.sqrt(i / len))
      d[(at + i) % n] += (low * 2.4 + (w - low) * 0.12) * e * gain
    }
  }
  return level(d, 0.9)
}

/** 풀벌레. chirp = 귀뚜라미처럼 서너 번씩 끊어 울고, 아니면 긴 울음이 천천히 부풀었다 잦아든다 */
export const insectLoop = (rate: number, seconds: number, rand: () => number, chirp: boolean) => {
  const n = Math.floor(rate * seconds)
  const d = new Float32Array(n)
  /** 울음 한 번: 소리 높이가 끝에서 조금 처진다 */
  const pulse = (at: number, len: number, freq: number, gain: number) => {
    const m = Math.floor(len * rate)
    let ph = 0
    for (let i = 0; i < m; i++) {
      const u = i / m
      ph += (2 * Math.PI * freq * (1 - 0.02 * u)) / rate
      const e = Math.sin(Math.PI * u)
      d[(Math.floor(at * rate) + i) % n] += (Math.sin(ph) + 0.18 * Math.sin(2 * ph)) * e * e * gain
    }
  }
  if (chirp) {
    for (let t = 0.05; t < seconds - 0.3; t += 0.42 + rand() * 0.3) {
      const f = 4250 + rand() * 90
      const k = 3 + Math.floor(rand() * 2)
      for (let j = 0; j < k; j++) pulse(t + j * 0.034, 0.024, f, 0.6 + 0.12 * j)
    }
  } else {
    const every = 1 / 38
    for (let t = 0; t < seconds; t += every) pulse(t, every * 0.8, 3150, 0.35 + 0.3 * Math.sin((2 * Math.PI * 2 * t) / seconds) ** 2)
  }
  return level(d, 0.9)
}
