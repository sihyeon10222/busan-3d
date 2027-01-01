import { Vector3 } from 'three/webgpu'
import { EYE, type CampusContext } from '../../../shared/lib/feature'
import { packTilt } from '../../../shared/scene/instance-field'
import { RANGES, SCOPE } from './bridge-atlas'
import type { Placed, Spot } from './fixtures'
import { text } from './messages'
import type { Piece, Rect, Sheet, SheetField } from './sheets'

/** 선교에서 자리를 알아야 하는 원형(scripts/kit/furniture.py) */
export const BRIDGE_PARTS = ['console_radar', 'console_chart', 'console_info', 'console_engine', 'bridge_panel', 'helm', 'chart_table']

/** 조종대 화면: 크기(m), 가운데의 높이, 원형의 원점에서 앞면까지, 밝기(노출을 곱한 뒤) */
const SCREEN = { w: 0.735, h: 0.4134, up: 1.163, front: -0.0985, bright: 0.62 }
/** 레이더가 한 바퀴 도는 시간(초) */
const TURN = 2.6
/** 타륜을 끝까지 돌린 각(도)과 그때의 타각, 도는 빠르기(1초에 도) */
const HELM = { wheel: 150, rudder: 35, speed: 110 }
/** 계기의 바늘이 가운데에서 끝까지 도는 각(도). 눈금판의 그림(bridge-atlas의 gauge)과 맞춘다 */
const DIAL = 120

interface Tools {
  ctx: CampusContext
  of(name: string): Placed[]
  offset(p: Placed, front: number, up: number, side: number): { x: number; y: number; z: number }
  rects: Record<string, Rect>
  field: SheetField
  /** 프레임마다 부를 일. false를 돌려주면 그만둔다 */
  moving: Set<(dt: number) => boolean>
  turnWheel(p: Piece): void
  floorY: number
}

/**
 * 실습선의 선교: 도는 레이더, 전자 해도, 항해 정보, 둥근 계기, 돌릴 수 있는 타륜, 해도대.
 * 화면의 숫자와 지도는 꾸며 낸 것이다. 반환: 할 일이 있는 자리들.
 */
export const openBridge = ({ ctx, of, offset, rects, field, moving, turnWheel, floorY }: Tools): Spot[] => {
  const sheets: Sheet[] = []
  const spots: Spot[] = []
  const stick = (p: Placed, front: number, up: number, side: number, w: number, h: number, cell: string, more: Partial<Sheet> = {}) => {
    const s: Sheet = { ...offset(p, front, up, side), yaw: p.yaw, w, h, rect: rects[cell], room: p.room, ...more }
    sheets.push(s)
    return s
  }
  const screen = (p: Placed, cell: string, bright = SCREEN.bright) => stick(p, SCREEN.front, SCREEN.up, 0, SCREEN.w, SCREEN.h, cell, { glow: bright })

  const m = SCREEN.w / SCOPE.w
  const sweeps: Sheet[] = []
  for (const p of of('console_radar')) {
    screen(p, 'radar')
    let k = 1
    const side = -SCOPE.shift * m
    const size = SCOPE.size * m
    const echo = stick(p, SCREEN.front + 0.001, SCREEN.up, side, size, size, `echo-${RANGES[k]}`, { glow: SCREEN.bright })
    sweeps.push(stick(p, SCREEN.front + 0.002, SCREEN.up, side, size, size, 'sweep', { glow: SCREEN.bright, spin: Math.random() * 6 }))
    spots.push({
      ...offset(p, 0.1, 1.1, 0),
      reach: 1.35,
      facing: 0.8,
      act: () => ({
        label: text.radarRange,
        run: () => {
          k = (k + 1) % RANGES.length
          echo.rect = rects[`echo-${RANGES[k]}`]
          field.touch(echo)
          ctx.sound('button')
        },
      }),
    })
  }
  for (const p of of('console_chart')) screen(p, 'ecdis')
  for (const p of of('console_info')) screen(p, 'info')

  // 둥근 계기: 기관 조종대의 넷과 창 위의 넷씩
  const needles: Record<string, Sheet[]> = { rudder: [], rpm: [], wind: [], heel: [] }
  const dial = (p: Placed, front: number, up: number, side: number, size: number, cell: string) => {
    stick(p, front, up, side, size, size, cell, { glow: 0.1 })
    needles[cell].push(stick(p, front + 0.001, up, side, (size * 24) / 176, size, 'needle', { glow: 0.3 }))
  }
  for (const p of of('console_engine')) {
    ;['rpm', 'rudder', 'rpm', 'heel'].forEach((c, i) => dial(p, -0.0958, 1.03, [-0.36, -0.12, 0.12, 0.36][i], 0.112, c))
    spots.push({ ...offset(p, 0.1, 1, 0), reach: 1.35, facing: 0.8, act: () => ({ label: text.horn, run: () => ctx.sound('ownHorn') }) })
  }
  for (const p of of('bridge_panel')) ['wind', 'rudder', 'rpm', 'heel'].forEach((c, i) => dial(p, 0.025, -0.155, [-0.84, -0.28, 0.28, 0.84][i], 0.19, c))

  // 타륜: 돌리면 타각 바늘이 따라 돈다
  let turn = 0
  let want = 0
  const steer = (p: Placed) =>
    turnWheel({ ...offset(p, 0.3, 0.93, 0), yaw: p.yaw, sx: 1, sy: 1, sz: 1, tilt: packTilt(Math.round((((turn + 180) % 360) - 180) / 1.5), 0), room: p.room })
  for (const p of of('helm')) {
    stick(p, -0.1185, 1.215, 0, 0.52, 0.2416, 'heading', { glow: 0.5 })
    steer(p)
    spots.push({
      ...offset(p, 0.3, 1.0, 0),
      reach: 1.4,
      facing: 0.6,
      act: () => ({
        label: text.helm,
        choices: text.helmWays.map((label, i) => ({
          label,
          run: () => {
            want = (i - 1) * HELM.wheel
            ctx.sound('pick')
            const go = (dt: number) => {
              turn += Math.sign(want - turn) * Math.min(Math.abs(want - turn), dt * HELM.speed)
              steer(p)
              return turn !== want
            }
            moving.add(go)
          },
        })),
      }),
    })
  }

  for (const p of of('chart_table')) {
    stick(p, 0.02, 0.9518, 0, 1.52, 0.912, 'paper', { flat: true })
    // 허리를 숙여 해도를 내려다본다
    const stand = offset(p, 0.72, 0, 0)
    spots.push({
      ...offset(p, 0.3, 1, 0),
      along: [Math.sin(p.yaw), Math.cos(p.yaw)],
      half: 0.7,
      reach: 1.4,
      facing: 0.45,
      act: () =>
        Math.hypot(stand.x - ctx.camera.position.x, stand.z - ctx.camera.position.z) < 0.2
          ? null
          : {
              label: text.readChart,
              run: () => {
                const at = offset(p, 0.05, 0.95, 0)
                ctx.approach(new Vector3(stand.x, floorY + EYE, stand.z), new Vector3(at.x, at.y, at.z))
              },
            },
    })
  }

  const point = (list: Sheet[], degrees: number) => {
    const spin = (degrees * Math.PI) / 180
    for (const s of list) {
      if (Math.abs((s.spin ?? 9) - spin) < 0.002) continue
      s.spin = spin
      field.touch(s)
    }
  }
  field.fill(sheets)
  let t = 0
  moving.add((dt) => {
    t += dt
    for (const s of sweeps) {
      s.spin = ((s.spin ?? 0) + (dt * Math.PI * 2) / TURN) % (Math.PI * 2)
      field.touch(s)
    }
    // 부두에 묶인 배라 기관은 멎어 있고, 바람과 기울기만 조금씩 흔들린다
    point(needles.rudder, ((turn / HELM.wheel) * HELM.rudder * DIAL) / 30)
    point(needles.rpm, -DIAL)
    point(needles.wind, -DIAL + (6.2 + Math.sin(t * 0.7) + 0.6 * Math.sin(t * 1.9)) * (DIAL / 15))
    point(needles.heel, 1.1 * Math.sin(t * 0.8))
    return true
  })
  // 조종대는 걸음을 막는 벽 선분으로도 적혀 있다. 그것에 가렸다고 보지 않는다
  return spots.map((s) => ({ ...s, bare: true }))
}
