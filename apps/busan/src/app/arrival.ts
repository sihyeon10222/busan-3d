/**
 * 도착할 자리가 아직 준비되지 않았을 때 하늘에서 기다리는 규칙.
 * from~to = 기다리는 동안 머무는 온 몫(0~1). to에서도 지붕 위에 떠 있어, 거리가 바뀌는 것이 아니라 도시가 내려다보인다.
 * settle = to에 다가가며 느려지는 정도(초당). 갑자기 서지 않고 점점 머문다.
 * zone = 정밀 구역을 기다리는 한도(초), street = 길과 가게가 있는 타일조차 없을 때의 한도(초). 이보다 느리면 있는 것으로 내려선다.
 * notice = 이만큼(초) 기다리면 까닭을 화면에 적는다
 */
export const ARRIVAL = { from: 0.42, to: 0.64, settle: 0.6, zone: 14, street: 20, notice: 1.2 }

export interface Awaiting {
  /** 온 몫(0~1)과 지금까지 기다린 시간(초) */
  progress: number
  waited: number
  /** 도착할 정밀 구역이 아직 켜지지 않았는지 */
  zone: boolean
  /** 도착할 자리의 타일에 아직 길과 가게가 없는지 */
  bare: boolean
}

export const shouldWait = ({ progress, waited, zone, bare }: Awaiting, a = ARRIVAL) =>
  progress > a.from && progress < a.to && ((zone && waited < a.zone) || (bare && waited < a.street))

/** 기다리는 동안의 빠르기(1이 보통). 얼마를 기다려도 to를 넘지 않는다. seconds = 이동 전체의 시간 */
export const hoverRate = (progress: number, seconds: number, a = ARRIVAL) => Math.min(1, Math.max(0, a.to - progress) * seconds * a.settle)
