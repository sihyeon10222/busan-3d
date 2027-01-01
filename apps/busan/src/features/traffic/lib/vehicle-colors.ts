/** 차체색(선형)과 비율. 원본 구역의 배치(scripts/web/zone_props.py의 CARC, CP)와 같다. */
const PRIVATE: [number[], number][] = [
  [[0.8, 0.8, 0.785], 0.26],
  [[0.62, 0.62, 0.6], 0.1],
  [[0.02, 0.021, 0.023], 0.19],
  [[0.1, 0.105, 0.11], 0.12],
  [[0.24, 0.25, 0.26], 0.1],
  [[0.46, 0.47, 0.48], 0.1],
  [[0.03, 0.05, 0.11], 0.06],
  [[0.18, 0.035, 0.03], 0.02],
  [[0.26, 0.23, 0.185], 0.03],
  [[0.05, 0.075, 0.07], 0.02],
]
const TAXI: [number[], number][] = [
  [[0.76, 0.76, 0.74], 0.55],
  [[0.5, 0.51, 0.52], 0.25],
  [[0.02, 0.02, 0.022], 0.2],
]
const TRUCK: [number[], number][] = [
  [[0.78, 0.78, 0.76], 0.62],
  [[0.13, 0.2, 0.34], 0.24],
  [[0.34, 0.36, 0.37], 0.14],
]
const BOX: [number[], number][] = [[[0.74, 0.74, 0.72], 1]]
const CONTAINER: [number[], number][] = [
  [[0.33, 0.06, 0.035], 0.3],
  [[0.03, 0.09, 0.26], 0.3],
  [[0.36, 0.17, 0.04], 0.2],
  [[0.04, 0.16, 0.09], 0.2],
]
const BUS: [number[], number][] = [[[0.78, 0.79, 0.79], 1]]
const SCOOTER: [number[], number][] = [
  [[0.3, 0.03, 0.03], 0.3],
  [[0.42, 0.42, 0.4], 0.3],
  [[0.02, 0.02, 0.022], 0.25],
  [[0.05, 0.12, 0.28], 0.15],
]

const table = (name: string) =>
  name.startsWith('taxi')
    ? TAXI
    : name === 'truck_1t'
      ? TRUCK
      : name === 'truck_5t'
        ? BOX
        : name === 'tractor_container'
          ? CONTAINER
          : name.startsWith('bus')
            ? BUS
            : name === 'moto_rider'
              ? SCOOTER
              : PRIVATE

export const COLORS = 256

/** 종류마다 난수(0~255)로 바로 찾는 색 256개. 같은 색도 조금씩 밝기가 다르다. */
export const paintTable = (name: string): Float32Array => {
  const list = table(name)
  const out = new Float32Array(COLORS * 3)
  for (let i = 0; i < COLORS; i++) {
    let r = (i + 0.5) / COLORS
    let k = 0
    while (k < list.length - 1 && (r -= list[k][1]) > 0) k++
    const gain = 0.94 + 0.12 * ((i * 0.618) % 1)
    list[k][0].forEach((v, q) => (out[i * 3 + q] = v * gain))
  }
  return out
}
