import { device } from './device'

/** 볼거리를 어디까지 그릴지. 주소의 spots=0|1|2나 nospots가 기기 단계의 값을 덮어쓴다. 앱(나무 비우기)과 부품 기능이 함께 읽는다. */
export const spotsLevel = (params: URLSearchParams): number => {
  if (params.has('nospots')) return 0
  const asked = params.get('spots')
  if (asked === '0' || asked === '1' || asked === '2') return Number(asked)
  return device.street.spots ?? (device.tier === 0 ? 2 : 1)
}
