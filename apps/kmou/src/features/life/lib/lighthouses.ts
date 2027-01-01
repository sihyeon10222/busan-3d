import { Mesh, type Group } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { lit, type Character } from './light-character'
import type { LightPoints } from '../../../shared/scene/light-points'
import { Shape, type Paint } from './shape'
import { createSolidMaterial } from './solid-material'

/** campus/osm/tags.json에서 온 등 하나. y = 그 자리 땅의 높이(물이면 0), h = 바다에서 등까지의 높이(m) */
export interface Beacon extends Character {
  id: string
  x: number
  z: number
  y: number
  h: number
  type: string
  color: 'red' | 'green' | 'yellow'
}

/** 등의 색(노출을 곱하기 전). 초록 등은 실제로도 푸른 기가 돈다 */
const GLOW = { red: [1, 0.04, 0.02], green: [0.04, 1, 0.42], yellow: [1, 0.6, 0.08] }
/** 몸체의 색. 우리나라 항만의 규칙: 초록 등을 단 왼쪽(좌현) 등대는 흰색, 붉은 등은 붉은색, 특수 표지는 노란색이다 */
const BODY = { red: [0.52, 0.035, 0.025], green: [0.82, 0.83, 0.82], yellow: [0.78, 0.46, 0.03] }
const STEEL: Paint = { color: [0.3, 0.31, 0.32], rough: 0.45, metal: 0.6 }
const DARK: Paint = { color: [0.03, 0.035, 0.04], rough: 0.25 }
const CONCRETE: Paint = { color: [0.42, 0.41, 0.38], rough: 0.85 }

/** 방파제 끝의 등대: 콘크리트 받침, 위로 갈수록 가는 몸통, 난간 두른 단, 유리 등롱과 지붕 */
const tower = (s: Shape, b: Beacon) => {
  const paint: Paint = { color: BODY[b.color], rough: 0.5 }
  const base = b.y
  const tall = Math.max(4, b.h - base)
  const r = Math.min(2.6, 0.7 + tall * 0.075)
  const at = (y: number): [number, number, number] => [b.x, base + y, b.z]
  const deck = tall - 1.5
  s.lathe(
    at(0),
    [
      [-1, r * 1.7],
      [0.7, r * 1.7],
      [0.7, 0],
    ],
    CONCRETE,
    24,
  )
  s.lathe(
    at(0.7),
    [
      [0, r],
      [deck * 0.12, r * 0.93],
      [deck - 1.7, r * 0.62],
      [deck - 0.95, r * 0.66],
      [deck - 0.7, r * 1.02],
      [deck - 0.5, r * 1.02],
      [deck - 0.5, 0],
    ],
    paint,
    24,
  )
  // 문과 창
  s.box([b.x, base + 1.8, b.z + r * 0.97], [0.95, 2.1, 0.12], { color: BODY[b.color].map((v) => v * 0.5), rough: 0.5 })
  for (let y = 5; y < deck - 2.4; y += 3.6) {
    const at0 = r * (1 - (0.38 * y) / deck)
    s.box([b.x, base + y, b.z + at0 - 0.05], [0.5, 0.75, 0.14], DARK)
    s.box([b.x, base + y + 1.4, b.z - at0 + 0.05], [0.5, 0.75, 0.14], DARK)
  }
  // 난간
  const rail = r * 0.96
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2
    s.box([b.x + Math.cos(a) * rail, base + deck + 0.72, b.z + Math.sin(a) * rail], [0.045, 1.0, 0.045], paint)
  }
  for (const y of [0.62, 1.2])
    s.lathe(
      at(deck + y),
      [
        [0, rail + 0.03],
        [0.05, rail + 0.03],
        [0.05, rail - 0.03],
        [0, rail - 0.03],
      ],
      paint,
      24,
    )
  // 등롱: 아래 벽, 유리, 지붕과 피뢰침
  const l = Math.max(0.42, r * 0.42)
  s.lathe(
    at(deck + 0.2),
    [
      [0, l],
      [0.65, l],
    ],
    paint,
    14,
  )
  s.lathe(
    at(deck + 0.85),
    [
      [0, l * 0.96],
      [0.95, l * 0.96],
    ],
    { color: [0.1, 0.13, 0.14], rough: 0.06 },
    14,
  )
  s.lathe(
    at(deck + 1.8),
    [
      [0, l * 1.18],
      [0.08, l * 1.18],
      [0.42, l * 0.55],
      [0.6, 0.09],
      [1.5, 0.03],
      [1.5, 0],
    ],
    paint,
    14,
  )
  return base + deck + 1.32
}

/** 물 위에 박은 측방 표지: 강관 말뚝, 발판, 두표(붉은 것은 원뿔, 초록 것은 원통) */
const pile = (s: Shape, b: Beacon, tall: number, floating: boolean) => {
  const paint: Paint = { color: b.color === 'green' ? [0.02, 0.24, 0.09] : BODY[b.color], rough: 0.5 }
  const at = (y: number): [number, number, number] => [b.x, b.y + y, b.z]
  if (floating)
    s.lathe(
      at(0),
      [
        [-1.5, 1.1],
        [0.55, 1.25],
        [0.8, 1.05],
        [0.8, 0.36],
        [tall - 1.7, 0.26],
        [tall - 1.7, 0],
      ],
      paint,
      18,
    )
  else {
    s.lathe(
      at(0),
      [
        [-4, 0.75],
        [2.6, 0.75],
        [2.6, 1.7],
        [2.85, 1.7],
        [2.85, 0.42],
        [tall - 1.6, 0.34],
        [tall - 1.6, 0],
      ],
      paint,
      18,
    )
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2
      s.box([b.x + Math.cos(a) * 1.62, b.y + 3.35, b.z + Math.sin(a) * 1.62], [0.05, 1, 0.05], paint)
    }
  }
  const top = tall - 1.6
  s.lathe(
    at(top),
    [
      [0, 0.06],
      [0.5, 0.06],
    ],
    STEEL,
    6,
  )
  s.lathe(
    at(top + 0.5),
    b.color === 'red'
      ? [
          [0, 0],
          [0, 0.45],
          [0.85, 0.02],
        ]
      : [
          [0, 0],
          [0, 0.36],
          [0.75, 0.36],
          [0.75, 0],
        ],
    paint,
    14,
  )
  return b.y + top + 0.25
}

/** 뭍의 특수 표지: 노란 기둥과 X자 두표 */
const post = (s: Shape, b: Beacon) => {
  const paint: Paint = { color: BODY.yellow, rough: 0.5 }
  const tall = Math.max(2.4, b.h)
  s.lathe(
    [b.x, b.y, b.z],
    [
      [0, 0.16],
      [tall - 0.7, 0.13],
      [tall - 0.7, 0],
    ],
    paint,
    12,
  )
  for (const k of [-1, 1]) {
    const [a, c] = [0.32, 0.05]
    const y = b.y + tall
    s.quad([b.x - a - c, y - a * k, b.z], [b.x - a + c, y - a * k, b.z], [b.x + a + c, y + a * k, b.z], [b.x + a - c, y + a * k, b.z], paint)
    s.quad(
      [b.x + a - c, y + a * k, b.z - 0.02],
      [b.x + a + c, y + a * k, b.z - 0.02],
      [b.x - a + c, y - a * k, b.z - 0.02],
      [b.x - a - c, y - a * k, b.z - 0.02],
      paint,
    )
  }
  return b.y + tall - 0.62
}

/** 방파제 등대와 항로표지. 자리, 등의 색, 등질, 높이는 OSM에 적힌 그대로이고 생김새는 우리나라 항만 등대의 흔한 꼴이다(추정) */
export const createLighthouses = (ctx: CampusContext, beacons: Beacon[], lights: LightPoints, root: Group) => {
  const s = new Shape()
  const lamps = beacons.map((b) => {
    if (b.type === 'light_minor') return { b, y: tower(s, b), r: 0.34, power: 10 }
    if (b.type === 'beacon_special_purpose') return { b, y: post(s, b), r: 0.1, power: 2.4 }
    return { b, y: pile(s, b, b.type.startsWith('buoy') ? 5.4 : 9, b.type.startsWith('buoy')), r: 0.16, power: 4.5 }
  })
  const mesh = new Mesh(s.build(), createSolidMaterial(ctx, 'life-lighthouse'))
  mesh.name = 'life-lighthouses'
  mesh.castShadow = mesh.receiveShadow = true
  root.add(mesh)
  let time = 0
  return {
    update(dt: number) {
      time += dt
      const night = ctx.night()
      if (night < 0.05) return
      lamps.forEach(({ b, y, r, power }, i) => {
        // 등대마다 때가 어긋나 있다
        lights.push(b.x, y, b.z, r, GLOW[b.color], power * night * lit(b, time + i * 1.37), undefined, r * 3.6)
      })
    },
  }
}
