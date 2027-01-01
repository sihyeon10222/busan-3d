/**
 * 해가 진 뒤 불빛이 화면에서 갖는 밝기. 발광에 곱하는 노출이 이 값을 넘지 않게 누른다. 17:30 원본에서 가게 안이 읽히는 화각의 노출은 12~33이다.
 * 노출은 장소마다 다르게 열리므로(밤에 17:30의 20~50배) 한 배율로 누르면 어두운 골목이 하얗게 날아간다.
 */
export const LAMPS_AT = { room: 18, sign: 38, lamp: 60 } as const
/** 따로 정하지 않은 발광을 가르는 경계(nit). 가게의 벽은 400 아래, 전구와 등판은 700 위다. 등까지 방만큼 누르면 빛무리가 사라진다 */
export const LAMP_FROM = [420, 700] as const
/** zone_soup.py의 nits8: 발광을 8비트에 담은 값(0~1) */
export const packNits = (q: number) => Math.log2(q + 1) / 14
/** 발광에 곱할 몫. 낮(night 0)에는 1이라 17:30과 한낮이 그대로다. 해질녘에도 노출이 다 열려 있어 night가 0.6일 때 다 누른다 */
export const dimmed = (at: number, exposure: number, night: number) => 1 + (Math.min(1, at / exposure) - 1) * Math.min(1, night / 0.6)
