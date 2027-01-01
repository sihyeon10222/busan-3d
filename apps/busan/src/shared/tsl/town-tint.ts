import { hash3, lum, stepBl } from './math'
import { cameraPosition, float, max, mix, positionWorld, select, smoothstep, uint, uniform, uvec3, vec3, type N } from './tsl'

/**
 * 벽색을 건물마다 다시 칠하는 스위치(0이면 타일에 든 색 그대로).
 * 하늘에서 본 사진의 시가지와 견주면 우리 벽은 크림색과 벽돌색에 몰려 있고 푸르스름한 흰색, 민트, 옅은 하늘색이 거의 없었다
 * (누런 화소 27% 대 사진 14%, 풀빛·청록·파랑을 더해 6% 대 20%. docs/web/v2/work_far.md 1절).
 */
export const townTint = uniform(1)

/**
 * 눈높이에서 옅은 칠을 가라앉히는 스위치(0이면 하늘에서 맞춘 색 그대로).
 * 하늘에서 본 사진에 맞춘 몫을 골목에 그대로 쓰면 한 화면에 푸르거나 초록인 집이 두세 채씩 선다. 골목의 사진은 벽돌, 베이지, 흰 칠이 대부분이다
 */
export const streetTint = uniform(1)

/** 눈이 벽보다 이만큼(m) 위로 오르는 동안 눈높이의 색에서 하늘에서 본 색으로 넘어간다. 부산타워(120m)에서 찍은 사진의 시가지는 이미 하늘의 색이다 */
export const ALOFT = { from: 22, to: 80 } as const
/** 눈높이에서 찬 칠(민트, 하늘색)과 따뜻한 칠(분홍, 노랑)에 남기는 채도, 타일에 든 찬 벽색에 남기는 채도 */
export const STREET_CHROMA = { cool: 0.22, warm: 0.6, tile: 0.4 } as const
/** 눈높이에서 벽돌색 벽 가운데 옅은 칠로 바꾸는 몫 */
export const STREET_REPAINT = 0.1

/** 벽돌색으로 보는 붉음(빨강 / 파랑, 선형) */
export const RUDDY = { from: 1.7, to: 2.4 } as const
/** 벽돌색 벽 가운데 옅은 칠로 바꾸는 몫 */
export const REPAINT = 0.42

/** 옅은 칠의 갈래: 누적 몫과 색(휘도 1로 맞춘 선형값), 원래 색에서 옮겨 가는 정도 */
export const PAINT_LOTS = [
  { upTo: 0.26, color: [1, 1, 1], pull: 0 }, // 타일의 크림색 그대로
  { upTo: 0.6, color: [0.975, 1.0, 1.05], pull: 0.9 }, // 찬 흰색, 회백색
  { upTo: 0.75, color: [0.8, 1.06, 0.98], pull: 0.75 }, // 민트
  { upTo: 0.86, color: [0.78, 1.02, 1.38], pull: 0.65 }, // 하늘색
  { upTo: 0.94, color: [1.14, 0.96, 1.0], pull: 0.7 }, // 옅은 분홍
  { upTo: 1, color: [1.1, 1.0, 0.68], pull: 0.7 }, // 옅은 노랑
] as const

/** 이 휘도를 넘는 벽은 넘는 몫을 slope배로 누른다 */
export const DUSTY = { knee: 0.45, slope: 0.6 } as const

/** 같은 규칙의 숫자판(시험용): 난수 roll이 고르는 갈래 */
export const paintLot = (roll: number) => PAINT_LOTS.findIndex((p) => roll < p.upTo)

/** 눈높이면 1, 하늘에서 내려다보면 0. 거리의 사진과 하늘의 사진에 따로 맞춘 색을 이 값으로 잇는다 */
export const streetLevel = (): N => smoothstep(ALOFT.from, ALOFT.to, cameraPosition.y.sub(positionWorld.y)).oneMinus()

/**
 * 건물 씨앗이 같으면 벽과 난간, 옥탑이 같은 색을 받는다. 짙은 회색과 검은 유리 건물의 벽(휘도 0.12 아래)은 그대로 둔다.
 * color = 타일에 든 벽색(선형), seed = 건물 씨앗(정수)
 */
export const paintWall = (raw: N, seed: N): N => {
  const calm = streetLevel().mul(streetTint).mul(townTint).toVar('streetCalm')
  // 타일의 색표에도 민트와 하늘색이 있다. 빨강보다 파랑이나 초록이 짙은 벽만 회색 쪽으로 당긴다
  const cool = stepBl(raw.y.max(raw.z).div(raw.x.max(0.01)), 1.04, 1.2)
  const color = mix(raw, vec3(lum(raw)), cool.mul(calm).mul(1 - STREET_CHROMA.tile)).toVar('wallRaw')
  const roll = hash3(uvec3(seed, uint(83), uint(19))).toVar('wallPaintRoll')
  const y = lum(color).toVar()
  const ruddy = stepBl(color.x.div(max(color.z, 0.01)), RUDDY.from, RUDDY.to).toVar()
  const last = PAINT_LOTS[PAINT_LOTS.length - 1]
  const pick = (of: (p: (typeof PAINT_LOTS)[number]) => N): N =>
    PAINT_LOTS.slice(0, -1).reduceRight<N>((acc, p) => select(roll.x.lessThan(p.upTo), of(p), acc), of(last))
  const bold = pick((p) => vec3(...p.color))
  const tone = mix(bold, vec3(1), calm.mul(select(bold.z.greaterThan(bold.x), float(1 - STREET_CHROMA.cool), float(1 - STREET_CHROMA.warm)))).toVar('wallTone')
  const pull = pick((p) => vec3(p.pull)).x
  // 벽돌집의 일부는 덧칠한 다세대다. 벽돌보다 두 배쯤 밝은 칠이 된다
  const bright = mix(y, y.mul(1.6).add(0.12).min(0.55), ruddy)
  // 볕을 정면으로 받는 흰 아파트가 종이처럼 날아가 창 줄이 읽히지 않는다. 새 페인트도 먼지가 앉아 반사율이 0.5 안팎이다
  const held = bright.sub(DUSTY.knee).max(0).mul(DUSTY.slope).add(bright.min(DUSTY.knee))
  const dusted = held.div(bright.max(0.01))
  const painted = mix(color, tone.mul(bright), pull).mul(dusted)
  const light = stepBl(y, 0.12, 0.24)
  const soft = mix(color, painted, light.mul(ruddy.oneMinus()))
  const keep = select(roll.y.lessThan(STREET_REPAINT), float(1), select(roll.y.lessThan(REPAINT), calm.oneMinus(), float(0)))
  const redone = mix(soft, tone.mul(held), ruddy.mul(keep))
  return mix(color, redone, townTint)
}
