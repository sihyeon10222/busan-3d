import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
  type CanvasTexture,
  type PerspectiveCamera,
} from 'three/webgpu'
import { createBridgeAtlas } from './bridge-atlas'
import { BODY, EYE, type CampusContext, type Prompt } from '../../../shared/lib/feature'
import { packTilt } from '../../../shared/scene/instance-field'
import { addLight } from '../../../shared/scene/light-points'
import { attribute, mix, varying, vec3, vec4 } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { BOARD, boardRows, paintDirectory, type Directory } from './directory-board'
import type { RoomMaterials } from './materials'
import { text } from './messages'
import { BRIDGE_PARTS, openBridge } from './bridge'
import { roomNumbers, signSpots, type SignDoor, type SignRoom } from './room-sign'
import { PieceField, SheetField, createSheetMaterial, type Gain, type Sheet } from './sheets'
import { canvasTexture, createSignAtlas, type Atlas } from './sign-atlas'
import type { Target } from './target'
import { frameBoard } from './board-view'
import { standBack } from './walk'

/** 자리가 놓인 것 하나(세계 좌표). 원형의 +x가 yaw 쪽이다 */
export interface Placed {
  x: number
  y: number
  z: number
  yaw: number
  color: [number, number, number]
  room: number
}

/** 층 하나에서 이 파일이 쓰는 것 */
export interface FixtureLevel {
  /** 건물 열쇠와 이름, 층(1부터) */
  key: string
  name: string
  floor: number
  /** 층마다의 이름. 없으면 1F, 2F... */
  floorNames: (string | undefined)[]
  /** 바닥의 높이 */
  y: number
  origin: number[]
  rooms: SignRoom[]
  doors: SignDoor[]
  walls: ArrayLike<number>
  /** 벽의 한 점이 받는 빛의 몫(lib/wall-light.ts). open이 끝나면 버려지므로 나중에 붙이는 것은 미리 재 둔다 */
  gainAt(room: number, x: number, y: number, z: number, yaw: number): Gain | undefined
  /** 원형 이름마다의 자리 */
  placed: Record<string, Placed[]>
}

/** 할 일이나 알림이 있는 자리. act는 부를 때마다 지금의 할 일을 준다(없으면 null) */
export interface Spot extends Target {
  act(): Prompt | null
  /**
   * 지금 그 앞에 마주 서서 읽는 중이면 그때 띄울 할 일, 아니면 null(게시판, 안내판). 판을 가리지 않게 이름과 단추를 걷는다.
   * 좁은 복도라 판의 아래가 잘리면, 거기 적힌 말(추정, 예시)만 note로 띄운다
   */
  reading?(): Prompt | null
}

/** 자리만 적힌 원형. 인스턴스로 그리지 않고 여기서 다룬다 */
export const MARKS = ['mark_board', 'mark_blind', 'mark_lens']
/** 하나씩 움직이는 부품의 원형 */
export const PARTS = ['blind_roll', 'blind_cloth', 'blind_bar', 'screen_cloth', 'can', 'bottle', 'cup', 'stream', 'helm_wheel'] as const
type Part = (typeof PARTS)[number]
/** 자리를 알아야 하는 원형 */
export const WATCHED = new Set([...MARKS, 'vending', 'dispenser', 'notice_board', 'directory', 'clock', 'screen_case', 'podium', ...BRIDGE_PARTS])

/** 층을 내렸다 다시 받아도 남는 것: 방마다 블라인드를 내렸는지, 켠 영사막, 화이트보드의 글씨 */
export interface Memory {
  blinds: Map<number, boolean>
  screens: Set<number>
  ink: Map<number, boolean>
}
export const createMemory = (): Memory => ({ blinds: new Map(), screens: new Set(), ink: new Map() })

/** 고르는 음료: 병인지, 색(scripts/kit/furniture.py의 DRINKS) */
const DRINKS: [boolean, [number, number, number]][] = [
  [true, [0.35, 0.62, 0.85]],
  [true, [0.1, 0.38, 0.12]],
  [false, [0.5, 0.25, 0.1]],
  [false, [0.08, 0.25, 0.7]],
  [false, [0.85, 0.32, 0.03]],
  [false, [0.7, 0.05, 0.06]],
]
/** 옆으로 누운 캔 */
const LYING = packTilt(60, 0)
/** 블라인드가 오르내리는 빠르기(1초에 창 높이의 몫)와, 창마다 늦게 떠나는 시간(초) */
const BLIND = { speed: 0.55, lag: 0.12, dim: 0.86 }
/** 영사막: 통의 아래 끝에서 화면까지(m), 화면의 크기(m), 막의 폭, 오르내리는 시간(초), 밝기(노출을 곱한 뒤) */
const SCREEN = { gap: 0.13, top: 0.06, w: 2.42, h: 1.361, cloth: 2.6, tail: 0.07, seconds: 3.6, bright: 0.92 }
/**
 * 프로젝터 렌즈의 자리(영사막 통의 자리표: 앞으로, 아래로, 옆으로). scripts/kit/interior.py의 자리와 맞춘다.
 * front는 여느 방의 값이다. 얕은 방은 기계를 당겨 달고 그 자리를 mark_lens로 적는다
 */
const LENS = { front: 3.93, down: 0.342, side: -0.08 }
/** 물러설 거리의 이만큼도 못 물러서면 판의 위아래가 화면의 단추에 가린다 */
const CUT = 0.9
/** 게시판의 크기(m). scripts/kit/furniture.py의 notice_board */
const NOTICE = { w: 1.8, h: 0.96 }
/** 판서가 다 써지는 시간(초)과 지우는 시간 */
const INK = { write: 6, wipe: 1.1, ratio: 980 / 300 }

const ease = (t: number) => t * t * (3 - 2 * t)

/** 자리 하나를 기준으로 앞뒤(front, 앞이 +), 위(up), 옆(side, 보는 사람의 오른쪽)으로 옮긴 점 */
export const offset = (p: Placed, front: number, up: number, side: number) => {
  const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)]
  return { x: p.x - front * c + side * s, y: p.y + up, z: p.z + front * s + side * c }
}

/**
 * 건물 안의 만질 수 있는 것과 벽의 표지: 자판기, 정수기, 블라인드, 영사막, 화이트보드, 시계, 게시판, 층 안내판, 문 옆의 번호판.
 * 자리는 층 파일의 가구 자리에서 읽고, 움직이는 부품과 글자는 화면이 그린다.
 */
export const createFixtures = (ctx: CampusContext, parts: Record<Part, BufferGeometry | null>, directory: () => Promise<Directory | null>) => {
  let atlas: Atlas | null = null
  const signs = () => (atlas ??= createSignAtlas(ctx.quality.smallTextures))
  /** 건물마다의 층 안내판 그림. 층들이 같이 쓰고, 쓰는 층이 없으면 버린다 */
  const boards = new Map<string, { texture: CanvasTexture; users: number; floors: number }>()
  /** 재질 한 벌. 방의 빛(mats)과 짝이라 mats와 함께 돌려쓴다 */
  type SheetKit = ReturnType<typeof createSheetMaterial>
  const kits = new WeakMap<RoomMaterials, { sign: SheetKit; board: SheetKit; screen?: SheetKit }>()
  const beam = createBeam()
  /** 선교의 화면 그림. 배에 오를 때 처음 그린다 */
  let bridge: Atlas | null = null

  const openBoard = async ({ key, name, floorNames }: FixtureLevel) => {
    const floors = (await directory())?.floors[key]
    if (!floors?.length) return null
    const had = boards.get(key)
    if (had) return had
    const k = ctx.quality.smallTextures ? 0.5 : 1
    const canvas = document.createElement('canvas')
    canvas.width = BOARD.w * k
    canvas.height = BOARD.h * k
    const g = canvas.getContext('2d')!
    g.scale(k, k)
    paintDirectory(g, name, floors, floorNames)
    const b = { texture: canvasTexture(canvas), users: 0, floors: floors.length }
    boards.set(key, b)
    return b
  }

  return {
    /** 한 층의 것을 세운다 */
    open(l: FixtureLevel, mats: RoomMaterials, memory: Memory) {
      const { texture, rects } = signs()
      let kit = kits.get(mats)
      if (!kit) kits.set(mats, (kit = { sign: createSheetMaterial(mats, texture), board: createSheetMaterial(mats, texture) }))
      const group = new Group()
      group.name = `campus-fixtures-${l.key}-${l.floor}`
      const field = new SheetField(kit.sign.material, 'campus-signs')
      const boardField = new SheetField(kit.board.material, 'campus-directory')
      boardField.mesh.renderOrder = 6
      group.add(boardField.mesh, field.mesh)
      const sheets: Sheet[] = []
      const actions: Spot[] = []
      const notes: Spot[] = []
      /** 프레임마다 할 일이 있는 것. false를 돌려주면 끝난 것이다 */
      const moving = new Set<(dt: number) => boolean>()
      const beams: Mesh[] = []
      const of = (name: string) => l.placed[name] ?? []
      const pool: Partial<Record<Part, PieceField>> = {}
      const piece = (part: Part, count: number, cast = false) => {
        const g = parts[part]
        if (!g || !count) return null
        const f = new PieceField(g, mats.loose, `campus-${part}`, count, cast)
        pool[part] = f
        group.add(f.mesh)
        return f
      }
      const gainOf = (p: Placed, up = 0, side = 0) => {
        const q = offset(p, 0, up, side)
        return l.gainAt(p.room, q.x, q.y, q.z, p.yaw)
      }
      const stick = (p: Placed, front: number, up: number, side: number, w: number, h: number, cell: string, more: Partial<Sheet> = {}) => {
        const s: Sheet = { ...offset(p, front, up, side), yaw: p.yaw, w, h, rect: rects[cell], room: p.room, gain: gainOf(p, up, side), ...more }
        sheets.push(s)
        return s
      }
      /** 벽에 걸린 판(w x h m)을 마주 보는 자리와 볼 점. 판이 화면에 다 들어올 만큼 물러서되, 뒤가 벽이면(좁은 복도) 벽 앞에서 멈춘다 */
      const standAt = (p: Placed, w: number, h: number) => {
        const cam = ctx.camera
        const { back, lift } = frameBoard(w, h, { fov: cam.fov, aspect: cam.aspect, width: innerWidth, height: innerHeight })
        const [ox, , oz] = l.origin
        const [x, z] = standBack(l.walls, p.x - ox, p.z - oz, -Math.cos(p.yaw), Math.sin(p.yaw), back, BODY)
        // 덜 물러섰으면 화면에서 옮겨야 할 높이도 그만큼 준다
        const near = Math.hypot(x + ox - p.x, z + oz - p.z) / back
        return { x: x + ox, z: z + oz, up: lift * near, back, cut: near < CUT }
      }
      /** 마주 서서 읽는 것 하나(게시판, 안내판) */
      const readable = (p: Placed, w: number, h: number, label: string, note: string | undefined, more: Partial<Spot>) => {
        const face = () => {
          const q = standAt(p, w, h)
          ctx.sound('step')
          ctx.approach(new Vector3(q.x, l.y + EYE, q.z), new Vector3(p.x, p.y + q.up, p.z))
        }
        const reading = () => {
          const q = standAt(p, w, h)
          if (Math.hypot(q.x - ctx.camera.position.x, q.z - ctx.camera.position.z) > 0.25) return null
          return { label: '', note: q.cut ? note : undefined }
        }
        // 세로로 긴 화면에서는 읽는 자리가 멀다. 거기서도 이 판이 뽑혀야 한다
        const reach = Math.max(more.reach ?? 2.5, standAt(p, w, h).back + 0.3)
        actions.push({ ...offset(p, 0.02, 0, 0), facing: 0.75, ...more, reach, reading, act: () => ({ label, run: face }) })
      }

      // 자판기
      const cans = piece('can', of('vending').length)
      const bottles = piece('bottle', of('vending').length)
      for (const p of of('vending')) {
        stick(p, 0.4012, 1.76, 0, 0.86, 0.1, 'drinks')
        for (const z of [1.42, 1.145, 0.87]) stick(p, 0.3925, z - 0.024, -0.085, 0.702, 0.0214, 'prices')
        const ids = { can: cans?.take() ?? 0, bottle: bottles?.take() ?? 0 }
        let phase: 'idle' | 'busy' | 'ready' = 'idle'
        let k = 0
        const show = (at: { x: number; y: number; z: number }, yaw: number, tilt?: number) => {
          const [bottle, color] = DRINKS[k]
          ;(bottle ? bottles : cans)?.set(bottle ? ids.bottle : ids.can, { ...at, yaw, sx: 1, sy: 1, sz: 1, tilt, color, room: p.room })
        }
        const hide = () => {
          cans?.hide(ids.can)
          bottles?.hide(ids.bottle)
        }
        const buy = (n: number) => {
          if (phase !== 'idle') return
          phase = 'busy'
          k = n
          ctx.sound('button')
          let t = 0
          let hit = 0
          moving.add((dt) => {
            t += dt
            // 단추를 누르고 안에서 굴러 나오기까지 1초 남짓. 그 뒤 꺼내는 곳으로 떨어져 한 번 튄다
            if (t < 1.1) return true
            const f = t - 1.1
            const drop = f < 0.16 ? 0.17 * (1 - (f / 0.16) ** 2) : Math.max(0, 0.02 * Math.sin(((f - 0.16) / 0.16) * Math.PI)) * (f < 0.32 ? 1 : 0)
            if (hit === 0) {
              ctx.sound('drop')
              hit = 1
            }
            show(offset(p, 0.325, 0.236 + drop, -0.16 + 0.1 * ease(Math.min(1, f / 0.7))), p.yaw, LYING)
            if (f < 0.7) return true
            phase = 'ready'
            return false
          })
        }
        const take = () => {
          if (phase !== 'ready') return
          phase = 'busy'
          ctx.sound('pick')
          hold(
            offset(p, 0.325, 0.236, -0.06),
            (at, yaw, t) => show(at, yaw, t < 0.35 ? LYING : undefined),
            hide,
            'openCan',
            () => (phase = 'idle'),
          )
        }
        actions.push({
          ...offset(p, 0.4, 1.35, 0),
          along: [Math.sin(p.yaw), Math.cos(p.yaw)],
          half: 0.4,
          reach: 1.9,
          facing: 0.55,
          act: () =>
            phase === 'ready'
              ? { label: text.takeDrink, run: take }
              : phase === 'busy'
                ? null
                : { label: text.vending, choices: text.drinks.map((label, n) => ({ label, run: () => buy(n) })) },
        })
      }

      /** 손에 들어 카메라 앞으로 가져왔다가 내린다. draw가 자리마다 그린다 */
      const hold = (
        from: { x: number; y: number; z: number },
        draw: (at: { x: number; y: number; z: number }, yaw: number, t: number) => void,
        hide: () => void,
        sound: string,
        done: () => void,
      ) => {
        let t = 0
        let heard = false
        const at = new Vector3()
        moving.add((dt) => {
          t += dt
          const cam = ctx.camera as PerspectiveCamera
          const up = ease(Math.min(1, t / 0.7))
          const down = ease(Math.min(1, Math.max(0, (t - 2.1) / 0.5)))
          at.set(0.14, -0.1 - down * 0.4, -0.56)
            .applyQuaternion(cam.quaternion)
            .add(cam.position)
          const dir = cam.getWorldDirection(new Vector3())
          draw(
            { x: from.x + (at.x - from.x) * up, y: from.y + (at.y - from.y) * up, z: from.z + (at.z - from.z) * up },
            Math.atan2(-dir.z, dir.x) + 0.5,
            t / 0.7,
          )
          if (t > 1.1 && !heard) {
            heard = true
            ctx.sound(sound)
          }
          if (t < 2.6) return true
          hide()
          done()
          return false
        })
      }

      // 정수기: 종이컵을 놓고 꼭지에서 물을 받는다
      const cups = piece('cup', of('dispenser').length)
      const streams = piece('stream', of('dispenser').length)
      for (const p of of('dispenser')) {
        stick(p, 0.3614, 1.045, -0.055, 0.05, 0.0225, 'cold')
        stick(p, 0.3614, 1.045, 0.055, 0.05, 0.0225, 'hot')
        const [cup, stream] = [cups?.take() ?? 0, streams?.take() ?? 0]
        let phase: 'idle' | 'busy' | 'ready' = 'idle'
        let side = 0
        const put = (at: { x: number; y: number; z: number }, yaw: number) => cups?.set(cup, { ...at, yaw, sx: 1, sy: 1, sz: 1, room: p.room })
        const pour = (s: number) => {
          if (phase !== 'idle') return
          phase = 'busy'
          side = s
          ctx.sound('button')
          put(offset(p, 0.29, 0.752, side), p.yaw)
          let t = 0
          let heard = false
          moving.add((dt) => {
            t += dt
            if (t > 0.35 && !heard) {
              heard = true
              ctx.sound('pour')
            }
            const on = t > 0.35 && t < 2.7
            if (on) {
              const top = offset(p, 0.29, 0.93, side)
              const long = Math.min(0.12, (t - 0.35) * 1.6)
              streams?.set(stream, { ...top, yaw: p.yaw + t * 9, sx: 1 + 0.25 * Math.sin(t * 40), sy: long, sz: 1, room: p.room })
            } else streams?.hide(stream)
            if (t < 2.9) return true
            phase = 'ready'
            return false
          })
        }
        const drink = () => {
          phase = 'busy'
          ctx.sound('pick')
          hold(
            offset(p, 0.29, 0.752, side),
            (at, yaw) => put({ ...at, y: at.y - 0.04 }, yaw),
            () => cups?.hide(cup),
            'sip',
            () => (phase = 'idle'),
          )
        }
        actions.push({
          ...offset(p, 0.3, 1.0, 0),
          reach: 1.6,
          facing: 0.6,
          act: () =>
            phase === 'ready'
              ? { label: text.takeCup, run: drink }
              : phase === 'busy'
                ? null
                : {
                    label: text.water,
                    choices: [
                      { label: text.taps.cold, run: () => pour(-0.055) },
                      { label: text.taps.hot, run: () => pour(0.055) },
                    ],
                  },
        })
      }

      // 블라인드: 방의 것을 함께 움직인다. 창마다 조금씩 늦게 떠난다
      const windows = of('mark_blind')
      const rolls = piece('blind_roll', windows.length)
      const cloths = piece('blind_cloth', windows.length, true)
      const bars = piece('blind_bar', windows.length)
      type Blind = { p: Placed; w: number; h: number; id: number; now: number; first: number }
      const byRoom = new Map<number, Blind[]>()
      for (const p of windows) {
        const [w, h] = [p.color[0] * 6 - 0.035, p.color[1] * 6 - 0.075]
        const b = { p, w, h, id: rolls?.take() ?? 0, now: p.color[2], first: p.color[2] }
        cloths?.take()
        bars?.take()
        rolls?.set(b.id, { ...p, color: undefined, sx: 1, sy: 1, sz: w })
        const list = byRoom.get(p.room)
        if (list) list.push(b)
        else byRoom.set(p.room, [b])
      }
      const hang = (b: Blind) => {
        const long = Math.max(0.012, b.now * b.h)
        cloths?.set(b.id, { x: b.p.x, y: b.p.y - 0.05, z: b.p.z, yaw: b.p.yaw, sx: 1, sy: long, sz: b.w - 0.02, room: b.p.room })
        bars?.set(b.id, { x: b.p.x, y: b.p.y - 0.05 - long, z: b.p.z, yaw: b.p.yaw, sx: 1, sy: 1, sz: b.w - 0.02, room: b.p.room })
      }
      /** 창에서 드는 빛: 처음(구웠을 때와 같다고 본다)에 견준 몫 */
      const dim = (room: number, list: Blind[]) => {
        const lets = (f: (b: Blind) => number) => list.reduce((n, b) => n + 1 - BLIND.dim * f(b), 0)
        mats.open[room] =
          lets((b) => b.now) /
          Math.max(
            0.1,
            lets((b) => b.first),
          )
      }
      for (const [room, list] of byRoom) {
        const kept = memory.blinds.get(room)
        if (kept !== undefined) list.forEach((b) => (b.now = kept ? 1 : 0))
        list.forEach(hang)
        dim(room, list)
        const low = () => memory.blinds.get(room) ?? list.reduce((n, b) => n + b.now, 0) / list.length > 0.6
        const toggle = () => {
          const down = !low()
          memory.blinds.set(room, down)
          ctx.sound('blind')
          let t = 0
          const run = (dt: number) => {
            // 도는 동안 다시 누르면 새로 시작한 쪽이 이어받는다
            if (memory.blinds.get(room) !== down) return false
            t += dt
            let left = false
            list.forEach((b, i) => {
              const goal = down ? 1 : 0
              if (t > i * BLIND.lag) b.now += Math.sign(goal - b.now) * Math.min(Math.abs(goal - b.now), dt * BLIND.speed)
              if (b.now !== goal) left = true
              hang(b)
            })
            dim(room, list)
            return left
          }
          moving.add(run)
        }
        for (const b of list)
          actions.push({
            // 창은 벽 두께 속에 있다. 가림을 벽 안쪽 면으로 재므로 방 안으로 조금 당겨 둔다
            ...offset(b.p, 0.2, -b.h * 0.45, 0),
            along: [Math.sin(b.p.yaw), Math.cos(b.p.yaw)],
            half: b.w / 2,
            reach: 1.7,
            facing: 0.72,
            act: () => ({ label: low() ? text.blindsUp : text.blindsDown, run: toggle }),
          })
      }

      // 영사막: 내려오면 프로젝터가 켜진다
      const cases = of('screen_case')
      const screens = piece('screen_cloth', cases.length, true)
      const screenBars = cases.length && parts.blind_bar ? new PieceField(parts.blind_bar, mats.loose, 'campus-screen-bar', cases.length) : null
      if (screenBars) group.add(screenBars.mesh)
      /** 막이 내려온 방. 화이트보드가 가려진다 */
      const covered = new Set<number>()
      cases.forEach((p) => {
        const id = screens?.take() ?? 0
        screenBars?.take()
        const full = SCREEN.top + SCREEN.h + SCREEN.tail
        const image = stick(p, 0.004, -SCREEN.gap - SCREEN.top - SCREEN.h / 2, 0, SCREEN.w, SCREEN.h, 'test', { glow: 0, shown: 0 })
        const mark = of('mark_lens').find((q) => q.room === p.room)
        const front = mark ? Math.hypot(mark.x - p.x, mark.z - p.z) : LENS.front
        const lens = stick({ ...p, yaw: p.yaw + Math.PI }, -front, -LENS.down, -LENS.side, 0.11, 0.11, 'spot', { glow: 0, shown: 0 })
        const ray = new Mesh(beam.geometry, beam.material)
        ray.position.set(p.x, p.y, p.z)
        ray.rotation.y = p.yaw
        ray.scale.x = front / LENS.front
        ray.visible = false
        ray.renderOrder = 9
        group.add(ray)
        beams.push(ray)
        let now = memory.screens.has(p.room) ? 1 : 0
        let light = now
        const draw = () => {
          const long = Math.max(0.01, now * full)
          const at = { x: p.x, y: p.y - SCREEN.gap, z: p.z, yaw: p.yaw, room: p.room }
          if (now > 0) {
            screens?.set(id, { ...at, sx: 1, sy: long, sz: SCREEN.cloth })
            screenBars?.set(id, { ...at, y: at.y - long + 0.02, sx: 1.6, sy: 1.6, sz: SCREEN.cloth + 0.06 })
          } else {
            screens?.hide(id)
            screenBars?.hide(id)
          }
          image.shown = light > 0 ? 1 : 0
          image.glow = light * SCREEN.bright
          lens.shown = image.shown
          lens.glow = light * 3
          ray.visible = light > 0.5
          field.touch(image)
          field.touch(lens)
          if (now > 0.25) covered.add(p.room)
          else covered.delete(p.room)
        }
        draw()
        const toggle = () => {
          const down = !memory.screens.has(p.room)
          if (down) memory.screens.add(p.room)
          else memory.screens.delete(p.room)
          ctx.sound('motor')
          let t = 0
          moving.add((dt) => {
            if (memory.screens.has(p.room) !== down) return false
            t += dt
            now = Math.min(1, Math.max(0, now + ((down ? 1 : -1) * dt) / SCREEN.seconds))
            // 켜질 때는 막이 다 내려온 뒤 천천히 밝아지고, 끌 때는 바로 꺼진다
            light = down ? (now < 1 ? 0 : Math.min(1, light + dt * 1.4)) : 0
            draw()
            return t < SCREEN.seconds + 2 && (down ? light < 1 : now > 0)
          })
        }
        const act = () => ({ label: memory.screens.has(p.room) ? text.screenUp : text.screenDown, run: toggle })
        // 교탁에 서거나(기계를 켜는 자리) 내려온 막 앞에 서면 뜬다
        const desk = of('podium').find((q) => q.room === p.room)
        if (desk) actions.push({ x: desk.x, y: desk.y + 1.1, z: desk.z, reach: 1.35, facing: 0.35, act })
        const low = offset(p, 0, -SCREEN.gap - SCREEN.h * 0.6, 0)
        actions.push({
          ...low,
          along: [Math.sin(p.yaw), Math.cos(p.yaw)],
          half: SCREEN.w / 2,
          reach: 1.9,
          facing: 0.6,
          act: () => (covered.has(p.room) ? act() : null),
        })
      })

      // 화이트보드: 글씨가 줄마다 써지고 왼쪽부터 지워진다
      of('mark_board').forEach((p) => {
        const w = Math.min(p.color[0] * 8 - 0.3, (p.color[1] * 4 - 0.16) * INK.ratio)
        const full = memory.ink.get(p.room) ?? p.room % 3 === 0
        const ink = stick(p, 0.0145, 0.01, 0, w, w / INK.ratio, `ink-${p.room % 2}`, { lines: 4, shown: full ? 1 : 0 })
        let busy = false
        const run = (write: boolean) => {
          if (busy) return
          busy = true
          memory.ink.set(p.room, write)
          let t = 0
          let heard = 0
          if (!write) ctx.sound('wipe')
          moving.add((dt) => {
            t += dt / (write ? INK.write : INK.wipe)
            if (write && t * INK.write > heard) {
              heard += 0.42
              ctx.sound('marker')
            }
            ink.shown = write ? Math.min(1, t) : 1
            ink.wiped = write ? 0 : Math.min(1, t)
            if (t >= 1) {
              ink.shown = write ? 1 : 0
              ink.wiped = 0
              busy = false
            }
            field.touch(ink)
            return t < 1
          })
        }
        actions.push({
          x: p.x,
          y: p.y,
          z: p.z,
          along: [Math.sin(p.yaw), Math.cos(p.yaw)],
          half: p.color[0] * 4,
          reach: 2.1,
          facing: 0.7,
          act: () => (busy || covered.has(p.room) ? null : { label: ink.shown ? text.wipe : text.write, run: () => run(!ink.shown) }),
        })
      })

      // 시계: 한국 시각. 초마다 바늘을 옮긴다
      const clocks = of('clock').map((p) => {
        stick(p, 0.0262, 0, 0, 0.292, 0.292, 'clock')
        notes.push({ x: p.x, y: p.y, z: p.z, reach: 6, facing: 0.985, act: () => ({ label: '', note: text.clock(...hourMinute()) }) })
        const thin = (0.292 * 32) / 380
        return (['hand-h', 'hand-m', 'hand-s'] as const).map((cell, i) => stick(p, 0.0275 + i * 0.0012, 0, 0, thin, 0.292, cell))
      })
      let second = -1
      const tell = () => {
        const s = Math.floor(Date.now() / 1000)
        if (s === second) return
        second = s
        const day = (s + 9 * 3600) % 43200
        for (const hands of clocks)
          [day / 43200, (day % 3600) / 3600, (day % 60) / 60].forEach((turn, i) => {
            hands[i].spin = turn * Math.PI * 2
            field.touch(hands[i])
          })
      }

      // 게시판: 종이를 조금씩 비뚤게 붙인다
      for (const p of of('notice_board')) {
        const seed = Math.abs(Math.round(p.x * 13 + p.z * 7))
        for (let i = 0; i < 10; i++) {
          const r = ((seed * 31 + i * 57) % 97) / 97
          if (r < 0.18) continue
          const [col, row] = [i % 5, Math.floor(i / 5)]
          const [u, v] = [(col - 2) * 0.342 + (r - 0.5) * 0.03, 0.228 - row * 0.452 + (((i * 41 + seed) % 11) / 11 - 0.5) * 0.02]
          stick(p, 0.0135, v, u, 0.29, 0.402, `poster-${(seed + i * 3) % text.posters.length}`, { spin: (r - 0.55) * 0.05 })
          stick(p, 0.0142, v + 0.186, u, 0.016, 0.016, 'pin')
        }
        readable(p, NOTICE.w, NOTICE.h, text.readNotice, text.posterNote, { along: [Math.sin(p.yaw), Math.cos(p.yaw)], half: 0.7 })
      }

      // 문 옆의 표지: 번호와 방의 종류, 화장실과 계단은 그림
      const numbers = roomNumbers(l.rooms, l.floor)
      const byId = new Map(l.rooms.map((r) => [r.id, r]))
      for (const s of signSpots(l.rooms, l.doors, l.walls)) {
        const room = byId.get(s.room)!
        const p: Placed = { x: s.x + l.origin[0], y: s.y, z: s.z + l.origin[2], yaw: s.yaw, color: [1, 1, 1], room: s.side }
        const number = numbers.get(s.room)
        if (number) {
          stick(p, 0.008, 1.55, 0, 0.28, 0.17, 'plate')
          ;[...number].forEach((d, i) => stick(p, 0.009, 1.556, -0.098 + i * 0.044, 0.046, 0.0666, d))
          stick(p, 0.009, 1.495, -0.022, 0.2, 0.0366, `kind-${room.kind}`)
        } else if (rects[`sign-${room.kind}`]) {
          stick(p, 0.008, 1.62, 0, 0.2, 0.236, `sign-${room.kind}`)
          if (room.kind === 'stair' && !l.floorNames[l.floor - 1])
            [...`${l.floor}F`].forEach((d, i, all) => stick(p, 0.008, 1.4, (i - (all.length - 1) / 2) * 0.085, 0.092, 0.133, d))
        }
        notes.push({ x: p.x, y: l.y + 1.55, z: p.z, reach: 2.4, facing: 0.93, act: () => ({ label: '', note: text.sign(text.room(number, room.name)) }) })
      }

      // 실습선의 선교
      let bridgeField: SheetField | null = null
      if (of('helm').length) {
        const p = of('helm')[0]
        bridge ??= createBridgeAtlas(ctx.quality.smallTextures, ((Math.atan2(Math.cos(p.yaw), Math.sin(p.yaw)) * 180) / Math.PI + 360) % 360)
        kit.screen ??= createSheetMaterial(mats, bridge.texture)
        const screens = (bridgeField = new SheetField(kit.screen.material, 'campus-bridge'))
        const wheel = piece('helm_wheel', 1)
        const id = wheel?.take() ?? 0
        group.add(screens.mesh)
        const done = openBridge({ ctx, of, offset, rects: bridge.rects, field: screens, moving, turnWheel: (q) => wheel?.set(id, q), floorY: l.y })
        actions.push(...done)
      }

      // 층 안내판: 그림은 건물마다 한 장이고, 지금 층의 표시만 얹는다
      let closed = false
      let board: { texture: CanvasTexture; users: number; floors: number } | null = null
      const boardGain = new Map(of('directory').map((p) => [p, gainOf(p)]))
      if (of('directory').length)
        void openBoard(l).then((b) => {
          if (!b || closed) return
          b.users++
          board = b
          kit.board.image.value = b.texture
          const [w, h] = [0.76, 0.94]
          boardField.fill(
            of('directory').map((p) => ({ ...offset(p, 0.0268, 0, 0), yaw: p.yaw, w, h, rect: [0, 0, 1, 1] as const, room: p.room, gain: boardGain.get(p) })),
          )
          const row = boardRows(b.floors).find((r) => r.floor === l.floor)
          if (!row) return
          const m = h / BOARD.h
          for (const p of of('directory')) {
            const up = h / 2 - (row.y + row.h / 2) * m
            const gain = boardGain.get(p)
            stick(p, 0.0274, up, 0, w - 0.04, row.h * m, 'mark', { gain })
            const tall = Math.min(0.036, row.h * m * 0.62)
            stick(p, 0.0276, up, w / 2 - 0.03 - (tall * 150) / 104, (tall * 150) / 52, tall, 'here', { gain })
          }
          field.fill(sheets)
          for (const p of of('directory')) readable(p, w, h, text.readBoard, undefined, { reach: 2.1 })
        })

      field.fill(sheets)
      tell()
      return {
        group,
        actions,
        notes,
        update(dt: number) {
          tell()
          for (const run of moving) if (!run(dt)) moving.delete(run)
        },
        drop() {
          closed = true
          field.dispose()
          boardField.dispose()
          bridgeField?.dispose()
          for (const f of [...Object.values(pool), screenBars]) f?.dispose()
          if (board && --board.users === 0) {
            board.texture.dispose()
            boards.delete(l.key)
          }
        },
      }
    },
  }
}
export type OpenFixtures = ReturnType<ReturnType<typeof createFixtures>['open']>

/** 한국 시각의 시(1~12)와 분 */
const hourMinute = (): [number, number] => {
  const m = Math.floor(Date.now() / 60000) + 540
  return [Math.floor(m / 60) % 12 || 12, m % 60]
}

/** 프로젝터에서 막으로 뻗는 옅은 빛줄기. 영사막 통의 자리표(원형의 x, 위, 옆)에 짓는다 */
const createBeam = () => {
  const [w, h] = [SCREEN.w / 2, SCREEN.h]
  const top = -SCREEN.gap - SCREEN.top
  const lens = [-LENS.front, -LENS.down, LENS.side]
  const corners = [
    [-0.01, top, -w],
    [-0.01, top, w],
    [-0.01, top - h, w],
    [-0.01, top - h, -w],
  ]
  const pos: number[] = []
  const far: number[] = []
  corners.forEach((c, i) => {
    pos.push(...lens, ...c, ...corners[(i + 1) % 4])
    far.push(0, 1, 1)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geometry.setAttribute('far', new Float32BufferAttribute(far, 1))
  const material = new MeshBasicNodeMaterial()
  material.name = 'campus-beam'
  material.lights = false
  addLight(material)
  material.side = DoubleSide
  const t = varying(attribute('far', 'float'))
  const beam = vec3(0.9, 0.95, 1)
    .mul(mix(0.075, 0.006, t.pow(0.45)))
    .div(world.exposure)
  material.colorNode = vec4(beam, 0)
  return { geometry, material }
}
