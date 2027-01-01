import type { Proto } from '../../../shared/scene/instance-field'
import { BOARD_UNTIL } from './board-reach'
import { PERSON_LODS, isPerson, type PropAssets } from './prop-assets'

/**
 * 가게 앞과 문 앞의 물건, 사람. 눈높이에서만 읽히는 작은 것이라 가까이서만 그린다(화분 0.4m는 110m에서 4화소).
 * 사라지는 거리 앞에서 제자리에서 줄어들므로(prop-material.ts의 gone) 툭 꺼지지 않는다.
 */
const STREET: Record<string, number[]> = {
  sign_a: BOARD_UNTIL,
  sign_x: BOARD_UNTIL,
  pot_a: [14, 45, 110],
  pot_b: [14, 45, 100],
  pot_row: [16, 50, 130],
  scooter: [16, 50, 150],
  bicycle: [14, 45, 120],
  cone: [25, 80],
  crates: [25, 90],
  boxes: [25, 80],
  vending: [30, 130],
  ac_floor: [25, 90],
  trash_bags: [18, 70],
  bench: [100],
  banner: [35, 170],
  stall: [22, 170],
  ...Object.fromEntries(
    ['walk_a', 'walk_b', 'walk_c', 'walk_d', 'walk_e', 'walk_f', 'walk_g', 'walk_h', 'stand_a', 'stand_b', 'stand_c'].map((k) => [k, [14, 50, 160]]),
  ),
}
/** 해수욕장의 사람. 하늘에서 본 모래밭이 비어 보이지 않게 타일의 사람(person_)과 같은 데까지 그린다 */
const SHORE = ['walk_a', 'walk_b', 'walk_c', 'walk_d', 'walk_e', 'walk_f', 'stand_a', 'stand_b', 'stand_c', 'stand_d']
  .concat(['sit_a', 'sit_b', 'sit_c', 'lie_a', 'lie_b', 'lie_c', 'dip_a', 'dip_b'])
  .map((k) => `shore_${k}`)
/** 거리 살림의 이름들. 기기 단계가 이것들의 거리만 따로 줄인다 */
export const isStreetProp = (name: string) => name in STREET

/**
 * 단계마다 그리는 거리(m). 마지막 값이 사라지는 거리다.
 * 화각 60도에 1280폭이면 1라디안이 약 1,100화소이고, 물체가 1.5화소 안팎이 되는 곳에서 끊었다. 0은 끝까지.
 */
const UNTIL: Record<string, number[]> = {
  tank_blue: [45, 1000],
  tank_yellow: [45, 1100],
  tank_steel: [45, 950],
  tank_panel: [140, 1300],
  ac_small: [60, 620],
  ac_row: [60, 850],
  ac_large: [90, 900],
  vent: [55, 420],
  antenna: [70, 300],
  dish: [60, 380],
  duct: [110, 750],
  solar: [110, 1000],
  canopy: [150, 1000],
  planter: [50, 550],
  lamp_arterial: [110, 850],
  lamp_alley: [80, 330],
  lamp_arm: [80, 260],
  pole_plain: [70, 520],
  pole_trans: [70, 560],
  signal_vehicle: [90, 650],
  signal_ped: [70, 260],
  shelter: [550],
  bus_sign: [260],
  parasol_straw: [60, 900],
  parasol_red: [60, 900],
  parasol_white: [60, 900],
  person_a: [14, 60, 480],
  person_b: [14, 60, 480],
  person_c: [14, 60, 480],
  person_d: [14, 60, 480],
  ...Object.fromEntries(SHORE.map((k) => [k, [24, 70, 480]])),
  tetrapod: [90, 420, 2700],
  sedan: [60, 190, 2300],
  suv: [60, 190, 2300],
  taxi: [60, 190, 2300],
  hatch: [60, 190, 2100],
  van: [60, 190, 2500],
  bus: [70, 300, 3000],
  truck_1t: [60, 190, 2300],
  truck_5t: [70, 260, 3000],
  tractor_container: [80, 300, 3000],
  container_ship: [200, 2600, 7000, 0],
  passenger_ship: [200, 1800, 5000, 0],
  cargo_ship: [450, 1600, 4500, 0],
  fishing_boat: [40, 120, 900, 7000],
  yacht: [6000],
  tug: [60, 200, 900, 9000],
  barge: [900, 0],
  sts_crane: [220, 3500, 0],
  gantry_crane: [180, 1900, 0],
  jib_crane: [320, 1100, 0],
  ...STREET,
}
/** 바위는 0.6~5.5배로 크기가 크게 달라 배율로 둘로 나눈다. 큰 것은 타일 단계와 상관없이 coast.ts가 그린다(export_props.py의 BIG_ROCK) */
export const BIG_ROCK = 1.6
const ROCK = [
  [80, 240, 450],
  [150, 500, 2700],
]

/**
 * 앞의 몇 단계가 그림자를 드리우는지. 그림자 단계(3)마다 한 번씩 더 그리므로 땅이나 지붕에 그림자가 눈에 띄는 것만 켠다.
 * 벽에 붙은 실외기와 가는 안테나는 그림자가 보이지 않는다.
 */
const CASTS: Record<string, number> = {
  tank_blue: 1,
  tank_yellow: 1,
  tank_steel: 1,
  tank_panel: 1,
  ac_large: 1,
  canopy: 1,
  lamp_arterial: 1,
  lamp_alley: 1,
  pole_plain: 1,
  pole_trans: 1,
  signal_vehicle: 1,
  shelter: 1,
  parasol_straw: 1,
  person_a: 1,
  person_b: 1,
  person_c: 1,
  person_d: 1,
  ...Object.fromEntries(SHORE.map((k) => [k, 1])),
  tetrapod: 1,
  rock_a: 1,
  rock_b: 1,
  rock_c: 1,
  sedan: 1,
  suv: 1,
  taxi: 1,
  hatch: 1,
  van: 1,
  bus: 2,
  truck_1t: 1,
  truck_5t: 2,
  tractor_container: 2,
  container_ship: 2,
  passenger_ship: 2,
  cargo_ship: 1,
  tug: 1,
  fishing_boat: 1,
  barge: 1,
  sts_crane: 2,
  gantry_crane: 2,
  jib_crane: 2,
  scooter: 1,
  vending: 1,
  stall: 1,
  ...Object.fromEntries(['walk_a', 'walk_b', 'walk_c', 'walk_d', 'walk_e', 'walk_f', 'walk_g', 'walk_h', 'stand_a', 'stand_b', 'stand_c'].map((k) => [k, 1])),
}

const FOREVER = 1e6

/** 원형 하나를 InstanceField가 쓰는 단계 목록으로 바꾼다. size는 바위의 크기 묶음(0 작은 것, 1 큰 것), scale은 거리의 배율. */
export const toProto = (a: PropAssets, name: string, size?: number, scale = 1): Proto => {
  // 표에 없는 원형(자료가 먼저 늘었을 때)은 가까이서만 그린다
  const until = (size === undefined ? (UNTIL[name] ?? [60, 200]) : ROCK[size]).map((d) => d * scale)
  const casts = CASTS[name] ?? 0
  // 사람의 첫 단계는 코앞에서만 쓰는 고운 것이다. 단계는 칸(64m)째로 고르므로 여기 넣으면 둘레의 모두에게 걸린다(near-people.ts가 따로 고른다)
  const from = isPerson(name) && a.info[name].lods.length >= PERSON_LODS ? 1 : 0
  const n = Math.min(until.length, a.info[name].lods.length - from)
  return {
    radius: a.radius(name),
    name: size === undefined ? name : `${name}-${size}`,
    lods: until.slice(0, n).map((d, i) => {
      const last = i === n - 1 ? until[until.length - 1] : d
      const reach = until[until.length - 1]
      return { geometry: a.geometry(name, i + from, reach), until: last || FOREVER, cast: i < casts }
    }),
  }
}
