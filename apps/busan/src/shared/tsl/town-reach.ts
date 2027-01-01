/**
 * 걸음(m). 지붕 높이 지도(maps.rooftop의 빨강)는 28m 둘레의 최고 높이를 36m로 고르게 편 값이라, 제 건물의 몫이 사라지는 40m 밖에서 걷기 시작한다.
 * 열세 걸음이면 11km에 닿는다. 2.7km에서 멈추면 수평으로 본 먼 고층의 유리가 도시를 둘러싼 산 대신 하늘을 비춘다.
 * 그래서 골목 건너의 집 하나하나는 가르지 못하고 "그 동네의 지붕 높이"가 비친다. 구역 둘레는 정밀한 높이 그림(town-mirror)이 따로 맡는다.
 */
export const REACH = { first: 40, grow: 1.6, steps: 13 } as const
/** 시선이 이 해발 높이(m)를 넘으면 더 걷지 않는다. 지도 안의 가장 높은 산과 건물보다 높다 */
export const CEILING = 850
/**
 * 지도 밖 지평선의 어두움(연출값): 수평으로 나간 시선은 하늘의 dim배를, 올려본 기울기가 top을 넘으면 하늘을 그대로 본다.
 * 반사용 환경이 보이는 하늘보다 밝은 동안에는 이 값으로도 먼 유리 고층이 옅다. 환경의 밝기가 바뀌면 다시 본다(1이면 끔)
 */
export const HORIZON = { dim: 0.85, top: 0.1 } as const
/**
 * 길 건너의 벽(40m 안). 높이 지도로는 가르지 못해, 구워 둔 하늘 트임에서 맞은편의 올려본 기울기를 어림한다.
 * low·high = 지평선 쪽(20도 아래)과 그 위의 하늘이 막힌 몫에 곱하는 기울기. 폭 8m 골목의 3층 집이 1.2쯤이고, 트인 큰길은 0.3쯤이다.
 * across = 맞은편 벽까지의 거리(m), roof = 창의 높이가 둘레 지붕의 몇 배일 때부터 어디까지 옅어지는지. 지붕보다 높은 창(고층, 랜드마크)에는 걸리지 않는다
 */
export const STREET = { low: 0.36, high: 1.6, across: [7, 15], roof: [0.6, 0.95], house: 9 } as const
/** 하늘이 트인 정도 둘에서 어림한 맞은편 지붕 선의 기울기(높이 / 수평 거리). 셰이더와 같은 식의 숫자판 */
export const streetRise = (low: number, high: number) => STREET.low * (1 - low) + STREET.high * (1 - high)
/** 길 건너의 벽이 비치는 몫(0~1). height = 땅에서 창까지, roofs = 둘레 지붕의 높이(m) */
export const streetShare = (height: number, roofs: number) => {
  const t = Math.min(1, Math.max(0, (height / Math.max(roofs, 3) - STREET.roof[0]) / (STREET.roof[1] - STREET.roof[0])))
  return 1 - t * t * (3 - 2 * t)
}

/** 지도의 지붕 높이에서 가림으로 치는 몫 */
export const TRIM = 0.72
/** i번째 걸음이 닿는 거리(m) */
export const reachAt = (i: number) => REACH.first * REACH.grow ** i
/**
 * 걸음 수를 줄인 기기 단계의 걸음. 처음(40m)과 끝(11km)은 그대로 두고 사이를 성기게 걷는다.
 * 끝을 당기면 수평으로 본 먼 고층의 유리가 산 대신 하늘을 비춰 단계마다 고층의 밝기가 달라진다
 */
export const strideFor = (steps: number) => {
  const n = Math.max(2, Math.round(steps))
  return { first: REACH.first, steps: n, grow: (reachAt(REACH.steps - 1) / REACH.first) ** (1 / (n - 1)) }
}

/** 같은 식의 숫자판(시험용) */
export const mirrorShareNumber = (glass: number, f0Glass: number, f0Wall: number, cosine: number) => {
  const k = (1 - Math.min(1, Math.max(0, cosine))) ** 5
  const g = glass * (f0Glass + (1 - f0Glass) * k)
  const w = (1 - glass) * (f0Wall + (1 - f0Wall) * k)
  return g / Math.max(g + w, 1e-5)
}
