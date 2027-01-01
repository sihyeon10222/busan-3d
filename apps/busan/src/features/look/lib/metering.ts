/** 재는 휘도의 범위(선형 장면 단위). 이 밖은 잘라 8비트에 로그로 담는다 */
export const METER_LOW = 2 ** -14
export const METER_HIGH = 2 ** 6
const SPAN = Math.log2(METER_HIGH / METER_LOW)

/** 8비트로 읽어 온 로그 휘도(RGBA의 R)들의 평균을 log2 휘도로 되돌린다. */
export const meanLog = (px: ArrayLike<number>) => {
  let sum = 0
  const n = px.length / 4
  for (let i = 0; i < px.length; i += 4) sum += px[i]
  return (sum / n / 255) * SPAN + Math.log2(METER_LOW)
}

/** 기준에서 이만큼(스톱)까지 벗어난 것은 따라가지 않는다. 하늘 화각끼리의 차이(도시가 많은지 바다가 많은지)로 노출이 흔들리지 않게 한다 */
export const METER_SLACK = 0.4

/**
 * 잰 밝기로 노출을 얼마나 더 열지(스톱). ref = 하늘 화각에서 잰 값(이때 0), share = 따라가는 몫.
 * 그늘진 골목에서는 열고, 볕 든 모래밭과 하늘을 볼 때는 조금 닫는다. 다 따라가면 어디서나 같은 밝기가 되므로 몫과 범위를 둔다.
 */
export const meterStops = (measured: number, ref: number, share: number, range: readonly [number, number]) => {
  const gap = ref - measured
  const past = Math.sign(gap) * Math.max(0, Math.abs(gap) - METER_SLACK)
  return Math.min(range[1], Math.max(range[0], past * share))
}

/** 화면의 밝은 쪽: 가장 밝은 share만큼의 칸의 로그 평균(log2 휘도). 볕 든 모래밭이나 흰 벽이 화면을 얼마나 채웠는지 본다 */
export const brightLog = (px: ArrayLike<number>, share = 0.3) => {
  const count = new Uint32Array(256)
  const n = px.length / 4
  for (let i = 0; i < px.length; i += 4) count[px[i]]++
  let left = Math.max(1, Math.round(n * share))
  const want = left
  let sum = 0
  for (let code = 255; code >= 0 && left > 0; code--) {
    const take = Math.min(left, count[code])
    sum += take * code
    left -= take
  }
  return (sum / want / 255) * SPAN + Math.log2(METER_LOW)
}

/** 노출을 곱한 뒤의 밝기(선형)가 이 값이면 화면 값 225다. 화면의 밝은 쪽 30%가 이보다 밝으면 하얗게 뜬 것으로 본다 */
export const WHITE_LEVEL = 0.6

/**
 * 밝은 쪽이 하얗게 뜨지 않게 닫을 양(스톱, 0 이하). bright = 밝은 쪽의 log2 휘도, exposure = 지금 노출(스톱), limit = 가장 많이 닫는 양.
 * 로그 평균만으로는 볕 든 모래밭이 짙은 하늘과 그늘진 건물에 묻혀 닫히지 않는다.
 */
export const highlightStops = (bright: number, exposure: number, share: number, limit: number) =>
  -Math.min(limit, Math.max(0, bright + exposure - Math.log2(WHITE_LEVEL)) * share)

/** 하늘이 화면을 이만큼(몫) 채우면 밝은 하늘에 맞춰 여는 양을 묶는다. 골목 위로 보이는 좁은 하늘은 이보다 작아 걸리지 않는다 */
export const SKY_SHARE = 0.13
/** 그 밝은 쪽이 넘지 않게 할 밝기(노출을 곱한 선형값, 화면 값 205 안팎)와, 그래도 열어 주는 양(스톱). 시간대의 값(time-looks.ts의 skyLeast)이 있으면 그것을 쓴다 */
const SKY_LEVEL = 0.45
export const SKY_LEAST = 0.3

/**
 * 어두운 화면에서 노출을 여는 양(스톱)을 밝은 하늘이 날아가지 않는 데까지로 묶는다.
 * 숲과 바다는 그늘져서가 아니라 본디 어두운 물체다. 평균만 보고 열면 숲이 화면을 채운 벼랑 위에서 하늘과 먼 도시가 하얗게 날아간다.
 * bright = 화면의 밝은 쪽 SKY_SHARE의 log2 휘도, exposure = 열기 전의 노출(스톱), least = 하늘이 밝아도 열어 주는 양(스톱)
 */
export const skyLimited = (open: number, bright: number, exposure: number, least = SKY_LEAST) =>
  Math.min(open, Math.max(least, Math.log2(SKY_LEVEL) - bright - exposure))
