import type { Clearing } from '../shared/lib/feature'
import { triple } from './view'
import type { View } from './view'

/** 멀리까지 비워야 하는 자리(m). 물 위에서 다리를 올려다보는 화각은 배와 컨테이너가 다리를 통째로 가린다 */
const REACH: Record<string, number> = { bukhang_D6: 420, gwangalli_M3: 160, taejongdae_T1: 60, taejongdae_T2: 60 }

export interface ZoneEntry {
  name: string
  /** 구역이 나무를 따로 세우는 원 [동, 북, 높이, 반지름] */
  clear?: [number, number, number, number][]
}

/**
 * 구역의 나무 자리. 높이는 3m 띄워 밑동의 오차를 덮는다. 숲을 심기 전에 알려야 해서 구역 기능이 아니라 여기서 넣는다.
 * 구역이 꺼져 있을 때는 도시의 나무가 서 있어야 하므로 구역 이름을 달아 둔다.
 */
export const groves = (zones: ZoneEntry[]): Clearing[] =>
  zones.flatMap((z) => (z.clear ?? []).map(([x, north, y, radius]) => ({ x, y: y + 3, z: -north, dx: 0, dz: -1, radius, reach: 0, zone: z.name })))

/** 산책로의 점 [동, 북, 높이, 반너비](scripts/web/export_spots.py)을 나무만 비우는 자리로 바꾼다. 길 한가운데에 숲의 나무가 서지 않게 한다. */
export const walkways = (points: [number, number, number, number][]): Clearing[] =>
  points.map(([x, north, y, half]) => ({ x, y: y + 3, z: -north, dx: 0, dz: -1, radius: half, reach: 0, trees: true }))

/** 이 높이(지면 위 m)까지를 눈높이 화각으로 본다. 광장과 계류장을 10~12m에서 내려다보는 화각까지 들고, 산마루 숲 위 16m의 망원 화각은 들지 않는다 */
const EYE_LEVEL = 14

/** 카메라가 지면이나 수면에서 떠 있는 높이(m). 바다 밑의 지형은 수면으로 본다 */
export const heightAbove = (pos: number[], groundAt: (x: number, z: number) => number) => pos[1] - Math.max(0, groundAt(pos[0], pos[2]))

/**
 * 화각 목록에 없지만 바다를 보러 서는 자리 [동, 남, 방위(도, 0=북 90=동), 비우는 거리]. 물가에서 떨어진 비탈 숲이라
 * 숲 자료(scripts/web/forest_planting.py의 물가 규칙)로는 비지 않는다. 미포 = 문탠로드에서 엘시티와 해운대 바다를 보는 자리
 */
const LOOKOUTS: [number, number, number, number][] = [[8990, -4585, 282, 110]]

export const lookouts = (groundAt: (x: number, z: number) => number): Clearing[] =>
  LOOKOUTS.map(([x, z, heading, reach]) => {
    const a = (heading * Math.PI) / 180
    return { x, y: groundAt(x, z) + 3, z, dx: Math.sin(a), dz: -Math.cos(a), radius: 6, reach, trees: true }
  })

/**
 * 눈높이 화각마다 카메라 둘레와 앞쪽을 비운다. 하늘 화각은 가릴 것이 없다.
 * 해발 높이로 고르면 산복의 골목(해발 100m 넘음)이 빠지고 바다 위의 낮은 하늘 화각이 들어 그 밑의 배가 사라진다.
 */
export const createClearings = (views: View[], zones: ZoneEntry[], groundAt: (x: number, z: number) => number): Clearing[] => [
  ...groves(zones),
  ...views
    .filter((v) => heightAbove(v.pos, groundAt) <= EYE_LEVEL)
    .map((v) => {
      const back = triple(v.back)
      const flat = Math.hypot(back.x, back.z) || 1
      return {
        x: v.pos[0],
        y: v.pos[1],
        z: v.pos[2],
        dx: -back.x / flat,
        dz: -back.z / flat,
        radius: 3.5,
        reach: REACH[v.id] ?? 9,
        ...(v.zone ? {} : { trees: true }),
      }
    }),
]
