import { geo, groupNames, placeText } from './messages'

/** 화면이 아는 장소 하나. 좌표는 three 기준(x 동, z 남) */
export interface UiPlace {
  id: string
  name: string
  line: string
  group: string
  x: number
  y: number
  z: number
  /** 보는 방향(도). 북 0, 시계 방향 */
  heading: number
}

/** 숫자 키 1~9. 하늘과 눈높이를 섞어 한 바퀴 돌 수 있게 골랐다. */
export const KEY_PLACES = ['gw_b', 'gwangalli_M1', 'w7_centum', 'w3_seomyeon', 'seomyeon_C5', 'w2_bukhang', 'w4_nampo', 'nampo_C4', 'taejongdae_T4']

export const toPlaces = (views: { id: string; name: string; group: string; line?: string; pos: number[]; back: number[] }[]): UiPlace[] => {
  const order = Object.keys(placeText)
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)
  return views
    .map((v) => {
      const [name, line] = placeText[v.id] ?? [v.name.replace(/^비교용:\s*/, ''), v.line ?? '']
      return { id: v.id, name, line, group: v.group, x: v.pos[0], y: v.pos[1], z: v.pos[2], heading: (Math.atan2(-v.back[0], v.back[2]) * 180) / Math.PI }
    })
    .sort((a, b) => rank(a.id) - rank(b.id))
}

export const groupPlaces = (places: UiPlace[]) => {
  const names = [...new Set([...groupNames, ...places.map((p) => p.group)])]
  return names.map((name) => ({ name, places: places.filter((p) => p.group === name) })).filter((g) => g.places.length)
}

export interface Bearing {
  name: string
  x: number
  /** 해발(m) */
  y: number
  z: number
  /** 겹칠 때 남기는 순서. 작을수록 먼저 */
  rank: number
  /** 누르면 갈 장소 */
  place?: string
}

/** 방향 표시줄에 새기는 지명. 좌표는 원본 지도 자료(산꼭대기, 해변, 역, 다리 모델의 중심)에서 옮겼다. */
export const BEARINGS: Bearing[] = [
  { name: geo.gwangalli, x: 3950, y: 5, z: -4250, rank: 1, place: 'gw_b' },
  { name: geo.seomyeon, x: -1500, y: 15, z: -4680, rank: 1, place: 'w3_seomyeon' },
  { name: geo.nampo, x: -4070, y: 12, z: 1862, rank: 1, place: 'w4_nampo' },
  { name: geo.taejongdae, x: 1470, y: 60, z: 7090, rank: 1, place: 'w5_taejongdae' },
  { name: geo.bukhang, x: -2400, y: 5, z: 320, rank: 2, place: 'w2_bukhang' },
  { name: geo.haeundae, x: 7606, y: 5, z: -4799, rank: 2 },
  { name: geo.bongnaesan, x: -1848, y: 387, z: 3716, rank: 3 },
  { name: geo.gwanganBridge, x: 4972, y: 49, z: -3497, rank: 3, place: 'gwangalli_M1' },
  { name: geo.centum, x: 5071, y: 10, z: -5840, rank: 3, place: 'w7_centum' },
  { name: geo.hwangnyeongsan, x: 584, y: 424, z: -4576, rank: 3 },
  { name: geo.harborBridge, x: -965, y: 60, z: 1140, rank: 4, place: 'bukhang_D6' },
  { name: geo.jangsan, x: 6312, y: 628, z: -8676, rank: 4 },
  { name: geo.songdo, x: -5359, y: 5, z: 4497, rank: 4 },
  { name: geo.busanStation, x: -3150, y: 6, z: 98, rank: 5 },
  { name: geo.eomgwangsan, x: -5009, y: 478, z: -2349, rank: 5 },
  { name: geo.gudeoksan, x: -6831, y: 506, z: -660, rank: 5 },
]
