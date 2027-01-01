import {
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  BufferAttribute,
  BufferGeometry,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  NoColorSpace,
  RGBAFormat,
  ShapeUtils,
  UnsignedByteType,
  Vector2,
  Vector3,
  type Material,
} from 'three/webgpu'
import { BODY, EYE, type BuildingFacts, type CampusContext, type Prompt } from '../../../shared/lib/feature'
import { loadBin, loadJson, loadPixels } from '../../../shared/lib/loader'
import { InstanceField, NO_TILT, type InstanceBlock, type Proto } from '../../../shared/scene/instance-field'
import { attribute, floor as floorOf, fract, positionWorld, sin, vec3 } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { buildGeometry } from './building-geometry'
import { forget } from '../../../shared/scene/release-uploaded'
import { LAMP, createRoomMaterials, layered, litLate, roomLamp, type MaterialInfo, type Probe, type RoomLight, type RoomMaterials } from './materials'
import { createFixtures, createMemory, MARKS, PARTS, WATCHED, type Memory, type OpenFixtures, type Placed, type Spot } from './fixtures'
import { kindsLine, type Directory } from './directory-board'
import { text } from './messages'
import { roomNumbers } from './room-sign'
import { createMachineGlow } from './sheets'
import { pickTarget, reachTo } from './target'
import { createWallLight } from './wall-light'
import { floorAt, hidden, inside, pushOut, rayPrism, slide, wallDistance, type LevelNav } from './walk'

interface LevelEntry {
  y: number
  h: number
  file: string
  /** 승강기가 서는 층 */
  lift?: boolean
  /** 층의 구운 빛 평균(하늘빛, 되비친 햇빛, 실내등) */
  mean: number[]
  /** 벽이 건물의 외곽선과 다른 층(필로티, 층마다 물러나는 배)의 둘레 */
  ring?: number[][]
  /** 층의 이름(배의 갑판). 건물의 층은 이름 없이 차례로 센다 */
  name?: string
}
interface BuildingEntry {
  key: string
  /** 시설 번호. 외곽선이 여럿인 시설은 열쇠만 다르다 */
  id: string
  name: string
  origin: number[]
  min: number[]
  max: number[]
  /** 외곽선(three 좌표의 x, z) */
  ring: number[][]
  /** 외곽선 안이지만 벽 없이 트인 자리(필로티)와 그 높이. 여기는 바깥이다 */
  open?: { ring: number[][]; y0: number; y1: number }[]
  levels: LevelEntry[]
}
/** 층 파일의 머리말(scripts/build_interiors.py) */
interface LevelHead {
  origin: number[]
  lightmap: { file: string; scale: number[]; probes?: Record<string, Probe> }
  rooms: RoomInfo[]
  doors: { p: number[]; yaw: number; w: number; a: number; b: number; flip?: number }[]
  elevators: { p: number[]; n: number[] }[]
  walls: number[][]
  floors: LevelNav['floors']
  ramps: LevelNav['ramps']
  inst: { proto: string; k: number; count: number }[]
}
/** 방 하나: 번호, 종류, 이름, 바닥의 다각형(건물 원점 기준), 구운 빛의 평균 */
interface RoomInfo {
  id: number
  kind: string
  name: string
  poly: number[][]
  /** 천장 높이(m) */
  h: number
  /** 바닥에 깐 재질의 이름 */
  floor?: string
  mean: number[]
}
interface Door {
  mesh: Group
  x: number
  y: number
  z: number
  yaw: number
  open: number
  /** 잇는 두 방 */
  a: number
  b: number
}
interface Level {
  entry: LevelEntry
  state: 'idle' | 'loading' | 'ready'
  /** 받고 있는 동안의 약속 */
  pending?: Promise<void>
  /** 잇달아 받지 못한 횟수와, 다시 받아 볼 때(초) */
  fails: number
  again: number
  /** 마지막으로 필요했던 때(초). 한동안 쓰이지 않으면 내린다 */
  used: number
  /** 받지 않은 층의 창 너머를 막는 어두운 벽 */
  shade: Mesh
  nav?: LevelNav
  field?: InstanceField
  /** 스스로 빛나는 가구의 면(자판기) */
  glow?: InstanceField
  /** 만질 수 있는 것과 벽의 표지 */
  fixtures?: OpenFixtures
  memory: Memory
  rooms: RoomInfo[]
  numbers: Map<number, string>
  /** 승강기: 내려서는 자리(세계 좌표), 복도 쪽 방향, 문의 자리 */
  lifts: { x: number; z: number; nx: number; nz: number; door: [number, number] }[]
  /** 앉을 수 있는 자리: x, y, z, 앉은 사람이 보는 방향(라디안) */
  seats: Float32Array
  /** 방마다 등이 켜졌는지. 재질이 읽는 배열 */
  on: number[]
  doors: Door[]
  drop?: () => void
}
interface Building {
  entry: BuildingEntry
  levels: Level[]
  /** 벽 선분으로 본 외곽선. 1층을 받기 전에는 이것으로 건물을 막는다 */
  outline: Float32Array
}

/** 건물에 이만큼(m) 다가가면 가까운 층의 방을 받는다. 품질 배율이 곱해진다 */
const REACH = 70
/**
 * 받지 않은 층의 가림벽은 이 거리(m) 안에서만 그림자를 드리운다. 드리우지 않으면 해와 달빛이 빈 층의 창을 앞뒤로 꿰뚫어,
 * 건물 그늘 속의 땅에 창 모양의 빛이 진다
 */
const SHADE_CAST = 60
/** 쓰이지 않은 층을 내리기까지(초) */
const KEEP = 6
/** 고른 층을 받아 보는 횟수. 그래도 못 받으면 그만두고 알린다 */
const TRIES = 3
/** 가림벽에서 하늘빛 평균에 곱하는 세기(받은 층과 눈으로 맞춘 값) */
const SKY = 1.6
/** 가구를 그리는 가장 먼 거리(m). 원형마다 더 짧게 줄 수 있다(작은 소품) */
const SEEN = 46
/** 문짝 원형의 폭(m). 문마다의 폭에 맞춰 늘인다 */
const LEAF = 0.9
/** 앉을 수 있는 가구와 앉은 눈높이(m, 바닥에서) */
const SEATS: Record<string, number> = { chair: 1.15, chair_ply: 1.15, office_chair: 1.2, stool: 1.3, sofa: 1.05, bench: 1.1, seat: 1.15, pilot_chair: 1.45 }

const NO_SEATS = new Float32Array()

/**
 * 문짝의 두 면이 저마다 제 방의 빛을 받게 방 번호를 적은 형상을 짓는다. 나머지 정점은 원형의 것을 함께 쓴다. flip = 경첩이 반대쪽인 두 짝 문의 둘째.
 * 재질 번호의 배열은 미리 옮겨 적는다. GPU에 올린 배열은 버려져 나중에 읽으면 비어 있다.
 * 방의 짝마다 한 번만 만들고 버리지 않는다. 버리면 함께 쓰는 정점까지 GPU에서 지워진다
 */
const createLeaf = (leaf: BufferGeometry) => {
  const base = Uint8Array.from(leaf.attributes.mat.array)
  const outer = Array.from({ length: leaf.attributes.mat.count }, (_, i) => leaf.attributes.normal.getZ(i) > 0)
  const made = new Map<string, BufferGeometry>()
  return (d: { a: number; b: number; flip?: number }) => {
    const [near, far] = d.flip ? [d.b || d.a, d.a] : [d.a, d.b || d.a]
    const key = `${near}/${far}`
    const had = made.get(key)
    if (had) return had
    const g = new BufferGeometry()
    for (const [name, a] of Object.entries(leaf.attributes)) g.setAttribute(name, a)
    g.setIndex(leaf.index)
    g.boundingSphere = leaf.boundingSphere
    const mat = base.slice()
    outer.forEach((out, i) => (mat[i * 4 + 1] = out ? far : near))
    g.setAttribute('mat', new BufferAttribute(mat, 4))
    made.set(key, g)
    return g
  }
}

const boxDistance = (b: BuildingEntry, p: Vector3) =>
  Math.hypot(Math.max(b.min[0] - p.x, 0, p.x - b.max[0]), Math.max(b.min[1] - p.y, 0, p.y - b.max[1]), Math.max(b.min[2] - p.z, 0, p.z - b.max[2]))

/**
 * 건물 안의 방. 건물에 다가가면 가까운 층부터 받아 붙이고, 멀어지면 내린다(scripts/build_interiors.py가 층마다 파일 하나로 쓴다).
 * 받지 않은 층은 창 너머를 어두운 벽으로 막아, 속이 빈 건물이 들여다보이지 않게 한다.
 */
export const createInteriors = async (ctx: CampusContext, shared: { room: RoomLight; glass: Material; emit: Material; root: Group }) => {
  const index = await loadJson<{ protos: string[]; buildings: BuildingEntry[] }>('campus/interior.json')
  let guide: Promise<Directory | null> | null = null
  /** 층 안내. 건물에 다가가거나 정보 창을 열 때 처음 받는다 */
  const directory = () =>
    (guide ??= loadJson<Directory>('campus/directory.json').catch((e: unknown) => {
      // 없어도 돌아가지만 안내판이 빈 판이 되고 정보 창의 출처가 빠진다. 다음에 다시 받아 본다
      console.error('층 안내를 받지 못함(scripts/build_directory.py가 쓴다)', e)
      guide = null
      return null
    }))
  /**
   * 방에 들어가야 쓰는 것: 가구의 원형, 실내 재질의 표와 그림, 만질 수 있는 것. 첫 층을 받을 때 함께 받는다.
   * 처음부터 받으면 건물 근처에 가지 않는 사람도 첫 화면에서 1MB 넘게 기다린다
   */
  const fetchKit = async () => {
    const size = ctx.quality.smallTextures ? 512 : 1024
    const [furniture, info, color, detail] = await Promise.all([
      loadBin('campus/furniture.bin'),
      loadJson<{ materials: MaterialInfo[]; layers: string[]; cols: number }>('campus/room.json'),
      loadPixels(`campus/room_a_${size}.webp`),
      loadPixels(`campus/room_n_${size}.webp`),
    ])
    const maps = { color: layered(color, info.layers.length, info.cols, true), detail: layered(detail, info.layers.length, info.cols, false) }
    const tune = (furniture.head.lods ?? {}) as Record<string, { near?: number; until?: number }>
    const protos: Proto[] = []
    const protoAt = new Map<string, number>()
    const glowProtos: Proto[] = []
    const glowAt = new Map<string, number>()
    const aside = new Set<string>([...MARKS, ...PARTS])
    index.protos.forEach((name, k) => {
      const { near, until = SEEN } = tune[name] ?? {}
      const shine = buildGeometry(furniture, `p${k}e`)
      if (shine) {
        glowAt.set(name, glowProtos.length)
        glowProtos.push({ name: `${name}-glow`, lods: [{ geometry: shine, until }] })
      }
      const geometry = buildGeometry(furniture, `p${k}i`)
      if (!geometry || aside.has(name)) return
      // 멀리서는 가벼운 판으로 바꾼다. 가까운 판이 끝나는 거리는 scripts/kit/furniture.py의 LODS가 정한다
      const coarse = buildGeometry(furniture, `p${k}li`)
      protoAt.set(name, protos.length)
      protos.push({
        name,
        lods: coarse
          ? [
              { geometry, until: near ?? until / 3 },
              { geometry: coarse, until },
            ]
          : [{ geometry, until }],
      })
    })
    const partOf = (name: string) => buildGeometry(furniture, `p${index.protos.indexOf(name)}i`)
    const doorAt = index.protos.indexOf('door')
    const leaf = buildGeometry(furniture, `p${doorAt}i`)
    return {
      table: info.materials,
      maps,
      protos,
      protoAt,
      glowProtos,
      glowAt,
      leafOf: leaf && createLeaf(leaf),
      pane: buildGeometry(furniture, `p${doorAt}g`),
      fixtures: createFixtures(ctx, Object.fromEntries(PARTS.map((n) => [n, partOf(n)])) as Parameters<typeof createFixtures>[1], directory),
    }
  }
  let kit: ReturnType<typeof fetchKit> | null = null
  const getKit = () =>
    (kit ??= fetchKit().catch((e: unknown) => {
      kit = null
      throw e
    }))
  const machineGlow = createMachineGlow()

  const dark = new MeshBasicNodeMaterial()
  dark.name = 'campus-room-shade'
  dark.side = DoubleSide
  // 받지 않은 층도 받은 층과 비슷한 밝기로 보여야 한다. 그 층의 구운 평균(하늘빛, 실내등)에 벽의 반사율쯤을 곱한다.
  // 하늘빛의 세기는 받은 층과 나란히 놓고 눈으로 맞춘 값이다
  const lit = attribute('lit', 'vec2')
  const sky = vec3(0.75, 0.82, 0.9).mul(lit.x.mul(SKY)).mul(world.daylight)
  // 층을 통째로 한 밝기로 두면 밤의 건물이 흰 띠를 두른 것처럼 보인다. 3.3m(방 한 칸)마다 밝기를 달리한다
  const bay = floorOf(positionWorld.div(vec3(3.3, 2.5, 3.3)))
  const each = fract(sin(bay.dot(vec3(12.9898, 78.233, 37.719))).mul(43758.5453))
  const lamp = vec3(1, 0.94, 0.86)
    .mul(lit.y.mul(LAMP))
    .mul(shared.room.level)
    .mul(each.mul(0.75).add(0.4))
    .mul(litLate(each.mul(255), shared.room.peek))
  dark.colorNode = sky
    .add(lamp)
    .mul(0.45)
    .add(vec3(0.002, 0.0022, 0.0026))

  /** 층 하나의 창 너머를 막는 벽: 외곽선을 0.5m 들여 세운다 */
  const shadeOf = (b: BuildingEntry, l: LevelEntry) => {
    const pos: number[] = []
    const ring = l.ring ?? b.ring
    const n = ring.length
    for (let i = 0; i < n; i++) {
      const [ax, az] = ring[i]
      const [bx, bz] = ring[(i + 1) % n]
      const len = Math.hypot(bx - ax, bz - az) || 1
      // 반시계로 도는 외곽선(동, 북)을 three 좌표로 옮기면 안쪽이 이 방향이다
      const nx = ((bz - az) / len) * 0.5
      const nz = (-(bx - ax) / len) * 0.5
      const y0 = l.y + 0.05
      const y1 = l.y + l.h - 0.05
      pos.push(ax + nx, y0, az + nz, bx + nx, y0, bz + nz, bx + nx, y1, bz + nz, ax + nx, y0, az + nz, bx + nx, y1, bz + nz, ax + nx, y1, az + nz)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(pos, 3))
    g.setAttribute('lit', new Float32BufferAttribute(Array.from({ length: pos.length / 3 }, () => [l.mean[0], l.mean[2]]).flat(), 2))
    const mesh = new Mesh(g, dark)
    mesh.name = `campus-shade-${b.key}`
    return mesh
  }

  /** 그림자만 드리우고 그리지 않는 재질 */
  const unseen = new MeshBasicNodeMaterial()
  unseen.name = 'campus-room-lid'
  unseen.side = DoubleSide
  unseen.colorWrite = unseen.depthWrite = false
  /**
   * 층의 햇빛 가리개. 그림자 그림은 해를 등진 면만 그리므로, 바깥벽과 지붕은 해를 가리지 못하고 방의 안쪽 면만 가린다.
   * 천장 위의 빈 층과 벽 두께로 든 햇빛이 천장과 벽이 만나는 모서리로 띠처럼 샌다. 천장 위의 둘레와 윗면, 벽이 만나는 귀를 외곽선 바로 안쪽에서 막는다
   */
  const lidOf = (b: BuildingEntry, l: LevelEntry, rooms: RoomInfo[]) => {
    const ring = l.ring ?? b.ring
    const n = ring.length
    const top = l.y + Math.max(l.h, ...rooms.map((r) => r.h + 0.35)) - 0.06
    // 창은 대개 천장 아래 10cm에서 끝난다. 이보다 낮추면 창을 가린다
    const from = Math.min(top - 0.1, l.y + Math.max(2.9, Math.min(...rooms.filter((r) => r.kind !== 'corridor').map((r) => r.h))) + 0.05)
    const pos: number[] = []
    const wall = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number) =>
      pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az)
    const inner = ring.map(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % n]
      const len = Math.hypot(bx - ax, bz - az) || 1
      return { ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, nx: ((bz - az) / len) * 0.06, nz: (-(bx - ax) / len) * 0.06 }
    })
    for (const e of inner) {
      const at = (t: number) => [e.ax + e.dx * t + e.nx, e.az + e.dz * t + e.nz] as const
      wall(...at(0), ...at(e.len), from, top)
      const post = Math.min(0.55, e.len / 2)
      wall(...at(0), ...at(post), l.y, from)
      wall(...at(e.len - post), ...at(e.len), l.y, from)
    }
    const flat = ring.map(([x, z]) => new Vector2(x, z))
    for (const t of ShapeUtils.triangulateShape(flat, [])) for (const i of t) pos.push(ring[i][0], top, ring[i][1])
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(pos, 3))
    const mesh = new Mesh(g, unseen)
    mesh.name = 'campus-room-lid'
    mesh.castShadow = true
    return mesh
  }

  const root = new Group()
  root.name = 'campus-interiors'
  shared.root.add(root)
  const buildings: Building[] = index.buildings.map((entry) => {
    const outline = new Float32Array(entry.ring.length * 4)
    entry.ring.forEach((p, i) => outline.set([p[0], p[1], ...entry.ring[(i + 1) % entry.ring.length]], i * 4))
    const levels = entry.levels.map((l): Level => {
      const shade = shadeOf(entry, l)
      root.add(shade)
      return {
        entry: l,
        state: 'idle',
        fails: 0,
        again: 0,
        used: 0,
        shade,
        doors: [],
        rooms: [],
        numbers: new Map(),
        memory: createMemory(),
        lifts: [],
        seats: new Float32Array(),
        on: [],
      }
    })
    return { entry, levels, outline }
  })

  /** 가구 그리기 묶음과 재질은 층이 내려가도 버리지 않고 다음 층이 다시 쓴다 */
  const idle: InstanceField[] = []
  const idleGlow: InstanceField[] = []
  const spare: RoomMaterials[] = []
  let loading = 0

  const load = (b: BuildingEntry, l: Level) => (l.pending ??= fetchLevel(b, l).finally(() => (l.pending = undefined)))
  const fetchLevel = async (b: BuildingEntry, l: Level) => {
    l.state = 'loading'
    loading++
    try {
      const [c, { table, maps, protos, protoAt, glowProtos, glowAt, leafOf, pane, fixtures }] = await Promise.all([loadBin(l.entry.file, true), getKit()])
      const head = c.head as unknown as LevelHead
      const px = await loadPixels(head.lightmap.file)
      const map = new DataTexture(new Uint8Array(px.pixels.buffer), px.width, px.height, RGBAFormat, UnsignedByteType)
      map.colorSpace = NoColorSpace
      map.minFilter = map.magFilter = LinearFilter
      map.needsUpdate = true
      const rooms: Record<string, number[]> = {}
      const sum = [0, 0, 0]
      for (const r of head.rooms) {
        rooms[r.id] = r.mean
        r.mean.forEach((v, i) => (sum[i] += v / head.rooms.length))
      }
      // 방 번호가 없는 것(문짝)은 층의 평균을 쓴다
      rooms[0] = sum
      // 재질은 층마다 새로 만들지 않는다. 한 벌에 이 층의 빛만 물린다
      const mats = spare.pop() ?? createRoomMaterials(table, maps, ctx, shared.room)
      mats.bind({ map, scale: head.lightmap.scale, rooms, probes: head.lightmap.probes }, [head.origin[0], l.entry.y, head.origin[2]])
      const { solid, loose, glow, on } = mats
      const group = new Group()
      group.name = `campus-rooms-${l.entry.file.slice(11, -4)}`
      const [ox, , oz] = head.origin
      group.position.set(ox, 0, oz)
      const owned: BufferGeometry[] = []
      for (const [prefix, material, shadow] of [
        ['i', solid, true],
        ['e', glow, false],
        ['g', shared.glass, false],
      ] as const) {
        const geometry = buildGeometry(c, prefix)
        if (!geometry) continue
        owned.push(geometry)
        const mesh = new Mesh(geometry, material)
        mesh.castShadow = mesh.receiveShadow = shadow
        if (prefix === 'g') mesh.renderOrder = 8
        group.add(mesh)
      }
      // 가구: 자리만 받아 원형을 여러 번 그린다
      const total = head.inst.reduce((n, i) => n + (protoAt.has(i.proto) ? i.count : 0), 0)
      const block: InstanceBlock = {
        count: total,
        proto: new Uint16Array(total),
        pos: new Float32Array(total * 4),
        scale: new Float32Array(total * 4),
        color: new Uint8Array(total * 4),
      }
      let at = 0
      const seats: number[] = []
      const placed: Record<string, Placed[]> = {}
      const lit: { p: number; from: number; to: number }[] = []
      for (const i of head.inst) {
        const sit = SEATS[i.proto]
        const xf = c.data[`inst${i.k}_xf`] as Float32Array
        const ct = c.data[`inst${i.k}_ct`] as Uint8Array
        if (WATCHED.has(i.proto))
          placed[i.proto] = Array.from({ length: i.count }, (_, j) => {
            const [x, y, z, yaw] = xf.subarray(j * 4, j * 4 + 4)
            const [r, g, b, room] = ct.subarray(j * 4, j * 4 + 4)
            return { x: x + ox, y, z: z + oz, yaw, color: [(r / 255) ** 2, (g / 255) ** 2, (b / 255) ** 2], room }
          })
        const p = protoAt.get(i.proto)
        if (p === undefined) continue
        const from = at
        for (let j = 0; j < i.count; j++, at++) {
          block.proto[at] = p
          block.pos.set([xf[j * 4] + ox, xf[j * 4 + 1], xf[j * 4 + 2] + oz, xf[j * 4 + 3]], at * 4)
          block.scale.set([1, 1, 1, NO_TILT], at * 4)
          block.color.set(ct.subarray(j * 4, j * 4 + 4), at * 4)
          // 원형의 의자는 -x를 보고 앉는다
          if (sit) seats.push(xf[j * 4] + ox, xf[j * 4 + 1] + sit, xf[j * 4 + 2] + oz, xf[j * 4 + 3] + Math.PI)
        }
        const g = glowAt.get(i.proto)
        if (g !== undefined) lit.push({ p: g, from, to: at })
      }
      // 빛나는 면이 있는 가구는 같은 자리에 그 면을 한 번 더 그린다
      let glowField: InstanceField | undefined
      if (lit.length) {
        const cut = <T extends Float32Array | Uint8Array>(a: T): T => {
          const out = new (a.constructor as new (n: number) => T)(lit.reduce((n, r) => n + r.to - r.from, 0) * 4)
          let o = 0
          for (const r of lit) {
            out.set(a.subarray(r.from * 4, r.to * 4), o)
            o += (r.to - r.from) * 4
          }
          return out
        }
        const proto = Uint16Array.from(lit.flatMap((r) => Array<number>(r.to - r.from).fill(r.p)))
        glowField = idleGlow.pop() ?? new InstanceField(glowProtos, machineGlow, 8, 0)
        glowField.distance = ctx.quality.distance
        glowField.add('level', { count: proto.length, proto, pos: cut(block.pos), scale: cut(block.scale), color: cut(block.color) })
        glowField.update(ctx.camera)
      }
      const field = idle.pop() ?? new InstanceField(protos, loose, 8, 0)
      field.distance = ctx.quality.distance
      for (const m of field.group.children) (m as Mesh).material = loose
      field.add('level', block)
      // 붙이기 전에 한 번 채운다. 빈 채로 그려지면 인스턴스 수가 정해지지 않아 그리기가 실패한다
      field.update(ctx.camera)
      // 문짝은 열리고 닫히므로 하나씩 둔다
      const doors = head.doors.map((d): Door => {
        const mesh = new Group()
        for (const [geometry, material] of [
          [leafOf?.(d), solid],
          [pane, shared.glass],
        ] as const) {
          if (!geometry) continue
          const part = new Mesh(geometry, material)
          part.receiveShadow = material === solid
          if (material !== solid) part.renderOrder = 8
          mesh.add(part)
        }
        mesh.position.set(d.p[0], d.p[1], d.p[2])
        mesh.rotation.y = d.yaw
        mesh.scale.x = d.w / LEAF
        group.add(mesh)
        return {
          mesh,
          x: ox + d.p[0] + Math.cos(d.yaw) * d.w * 0.5,
          y: d.p[1],
          z: oz + d.p[2] - Math.sin(d.yaw) * d.w * 0.5,
          yaw: d.yaw,
          open: 0,
          a: d.a,
          b: d.b,
        }
      })
      const floorNo = b.levels.indexOf(l.entry) + 1
      const wallLight = createWallLight(c, px, head.lightmap.scale, rooms)
      const things = fixtures.open(
        {
          key: b.key,
          name: b.name,
          floor: floorNo,
          floorNames: b.levels.map((q) => q.name),
          y: l.entry.y,
          origin: head.origin,
          rooms: head.rooms,
          doors: head.doors,
          walls: head.walls.flat(),
          gainAt: (id, x, y, z, yaw) => wallLight.at(id, x - ox, y, z - oz, yaw),
          placed,
        },
        mats,
        l.memory,
      )
      wallLight.drop()
      const lid = lidOf(b, l.entry, head.rooms)
      owned.push(lid.geometry)
      root.add(group, field.group, things.group, lid)
      if (glowField) root.add(glowField.group)
      l.nav = { y: l.entry.y, h: l.entry.h, walls: new Float32Array(head.walls.flat()), floors: head.floors, ramps: head.ramps }
      l.doors = doors
      l.rooms = head.rooms
      l.numbers = roomNumbers(head.rooms, floorNo)
      l.fixtures = things
      l.glow = glowField
      l.lifts = head.elevators.map((e) => ({
        x: ox + e.p[0] + e.n[0] * 0.9,
        z: oz + e.p[2] + e.n[1] * 0.9,
        nx: e.n[0],
        nz: e.n[1],
        // 문은 벽 두께의 가운데에 있다. 눈길이 문설주에 가리지 않게 복도 쪽 벽면까지 내놓는다
        door: [ox + e.p[0] + e.n[0] * 0.17, oz + e.p[2] + e.n[1] * 0.17],
      }))
      l.seats = new Float32Array(seats)
      l.on = on
      l.shade.visible = false
      l.state = 'ready'
      l.fails = 0
      l.drop = () => {
        root.remove(group, field.group, things.group, lid)
        things.drop()
        l.fixtures = undefined
        if (glowField) {
          root.remove(glowField.group)
          glowField.remove('level')
          idleGlow.push(glowField)
          l.glow = undefined
        }
        field.remove('level')
        idle.push(field)
        for (const o of [group, things.group, lid]) forget(o)
        for (const g of owned) g.dispose()
        map.dispose()
        spare.push(mats)
        l.rooms = []
        l.lifts = []
        l.seats = new Float32Array()
        l.nav = undefined
        l.field = undefined
        l.doors = []
        l.shade.visible = true
        l.state = 'idle'
        l.drop = undefined
      }
      l.field = field
    } catch (e) {
      console.error('방을 받지 못함', l.entry.file, e)
      l.state = 'idle'
      // 받지 못하는 파일을 쉬지 않고 다시 부르지 않는다. 실패할 때마다 두 배로 쉰다(1분까지)
      l.fails++
      l.again = clock + Math.min(60, 2 ** l.fails)
    } finally {
      loading--
    }
  }

  /** 그 높이의 외곽선. 배는 층마다 물러나 있어 다르다. 필로티 층의 둘레는 쓰지 않는다(트인 자리도 건물의 기둥에 막혀야 한다) */
  const ringAt = (b: Building, y: number) =>
    b.levels.find((l) => l.entry.name && l.entry.ring && y >= l.entry.y && y < l.entry.y + l.entry.h)?.entry.ring ?? b.entry.ring

  const eye = new Vector3()
  /** 카메라가 들어가 있는 건물 */
  let host: Building | undefined
  let clock = 0
  let tick = 0
  /** 받아야 할 층을 고른다: 가까운 건물에서, 카메라 높이에 가까운 층부터. 건물 안에 있으면 위아래 층까지 */
  const choose = () => {
    const reach = REACH * ctx.quality.distance
    for (const b of buildings) {
      const d = boxDistance(b.entry, eye)
      // 창을 꿰뚫은 빛은 멀리서는 보이지 않는다. 층마다 그림자를 그리면 그리기가 170번 넘게 는다
      for (const l of b.levels) l.shade.castShadow = d < SHADE_CAST
      if (d > reach) continue
      const within = d === 0 && inside(ringAt(b, eye.y), eye.x, eye.z)
      const n = within ? 3 : Math.max(1, Math.round(ctx.quality.distance * 2.4))
      const near = [...b.levels].sort((p, q) => Math.abs(p.entry.y + 1.6 - eye.y) - Math.abs(q.entry.y + 1.6 - eye.y)).slice(0, n)
      for (const l of near) {
        l.used = clock
        // 한꺼번에 여럿을 받으면 풀고 올리는 동안 화면이 멈칫한다
        if (l.state === 'idle' && loading < 2 && clock >= l.again) void load(b.entry, l)
      }
    }
    for (const b of buildings) for (const l of b.levels) if (l.state === 'ready' && clock - l.used > KEEP) l.drop?.()
  }

  /** 카메라가 선 층과 방 */
  let floor: Level | undefined
  let room: RoomInfo | undefined
  const locate = () => {
    floor = host?.levels.find((l) => l.state === 'ready' && eye.y >= l.entry.y && eye.y < l.entry.y + l.entry.h)
    const [ox, , oz] = host?.entry.origin ?? [0, 0, 0]
    room = floor?.rooms.find((r) => inside(r.poly, eye.x - ox, eye.z - oz))
  }
  /** 화면 아래에 잠깐 띄우는 말 */
  let notice: { text: string; until: number } | null = null
  /** 마지막으로 고른 층의 차례. 새로 고르면 앞의 것은 받아져도 옮기지 않는다 */
  let trip = 0
  /** 고른 층으로 옮긴다. 받지 않은 층이면 받고 나서. 기다리는 사이 건물을 나서거나 들어섰으면 끌고 가지 않는다 */
  const travel = async (b: Building, to: Level, land: () => void) => {
    const mine = ++trip
    const asked = host
    const stale = () => mine !== trip || host !== asked
    if (to.state !== 'ready') notice = { text: text.fetching, until: Infinity }
    for (let n = 0; n < TRIES && to.state !== 'ready'; n++) {
      if (n) await new Promise((done) => setTimeout(done, 700 * n))
      if (stale()) break
      to.used = clock + 20
      await load(b.entry, to)
    }
    if (mine !== trip) return
    notice = null
    if (stale()) return
    if (to.state !== 'ready') {
      notice = { text: text.noFloor, until: clock + 5 }
      return
    }
    to.used = clock + 20
    land()
  }
  /** 승강기: 고른 층의 같은 자리 승강기 앞으로 옮긴다 */
  const ride = (b: Building, from: { x: number; z: number }, to: Level) =>
    void travel(b, to, () => {
      const lift = [...to.lifts].sort((p, q) => Math.hypot(p.x - from.x, p.z - from.z) - Math.hypot(q.x - from.x, q.z - from.z))[0]
      if (!lift) return
      const y = to.entry.y + EYE
      // 내린 사람의 등 뒤, 승강기 문에서 난다
      ctx.sound('lift', { x: lift.x - lift.nx * 0.9, y, z: lift.z - lift.nz * 0.9 })
      ctx.moveTo(new Vector3(lift.x, y, lift.z), new Vector3(lift.x + lift.nx * 4, y, lift.z + lift.nz * 4))
    })
  /** 층에 처음 들어서는 자리: 승강기 앞, 없으면 계단실 문 앞의 복도, 그것도 없으면 가장 넓은 방 */
  const arrival = (b: Building, l: Level): [Vector3, Vector3] => {
    const y = l.entry.y + EYE
    const [ox, , oz] = b.entry.origin
    const halls = l.rooms.filter((r) => r.kind === 'corridor')
    const span = (r: RoomInfo) =>
      Math.abs(r.poly.reduce((n, p, i) => n + p[0] * r.poly[(i + 1) % r.poly.length][1] - p[1] * r.poly[(i + 1) % r.poly.length][0], 0))
    const big = [...(halls.length ? halls : l.rooms)].sort((p, q) => span(q) - span(p))[0]
    const c = big.poly.reduce((n, p) => [n[0] + p[0] / big.poly.length, n[1] + p[1] / big.poly.length], [0, 0])
    /** 선 자리에서 복도를 따라 멀리 본다. 맞은편 벽을 보고 서면 어디인지 알 수 없다 */
    const down = (x: number, z: number) => {
      const hall = halls.find((r) => inside(r.poly, x, z)) ?? big
      const far = hall.poly.reduce((m, p) => (Math.hypot(p[0] - x, p[1] - z) > Math.hypot(m[0] - x, m[1] - z) ? p : m))
      return new Vector3(far[0] + ox, y, far[1] + oz)
    }
    const lift = l.lifts[0]
    if (lift) return [new Vector3(lift.x, y, lift.z), down(lift.x - ox, lift.z - oz)]
    const stairs = new Set(l.rooms.filter((r) => r.kind === 'stair').map((r) => r.id))
    for (const d of l.doors) {
      if (!stairs.has(d.a) && !stairs.has(d.b)) continue
      const [x, z] = [d.x - ox, d.z - oz]
      for (const s of [1, -1]) {
        const p = [x + Math.sin(d.yaw) * s, z + Math.cos(d.yaw) * s]
        const hall = halls.find((r) => inside(r.poly, p[0], p[1]))
        if (hall) return [new Vector3(p[0] + ox, y, p[1] + oz), down(p[0], p[1])]
      }
    }
    // 오목한 방의 가운데는 방 밖일 수 있다. 그때는 걸을 수 있는 바닥 조각의 가운데에 선다
    const at = inside(big.poly, c[0], c[1]) ? c : (l.nav?.floors[0].poly.reduce((n, p, _, a) => [n[0] + p[0] / a.length, n[1] + p[1] / a.length], [0, 0]) ?? c)
    const far = big.poly.reduce((m, p) => (Math.hypot(p[0] - at[0], p[1] - at[1]) > Math.hypot(m[0] - at[0], m[1] - at[1]) ? p : m))
    return [new Vector3(at[0] + ox, y, at[1] + oz), new Vector3(far[0] + ox, y, far[1] + oz)]
  }
  /** 정보 창에서 고른 층으로 간다 */
  const enter = (b: Building, to: Level) =>
    void travel(b, to, () => {
      const [from, at] = arrival(b, to)
      ctx.sound('door')
      ctx.moveTo(from, at)
    })

  const gaze = new Vector3()
  /** 게시판이나 안내판 앞에 마주 서 있는지 */
  let reading = false
  const prompt = (): Prompt | null => {
    const p = asking()
    if (notice && clock > notice.until) notice = null
    return notice ? { label: '', ...p, note: notice.text } : p
  }
  /** 가장 가깝고 가장 똑바로 보는 것의 할 일. 아무것도 없으면 방의 불 */
  const asking = (): Prompt | null => {
    reading = false
    if (!host || !floor) return null
    const [b, l] = [host, floor]
    ctx.camera.getWorldDirection(gaze)
    const spots: Spot[] = [...(l.fixtures?.actions ?? [])]
    for (const e of l.lifts)
      spots.push({
        // 내려선 자리가 아니라 문을 본다. 내려선 자리로 재면 거기 선 동안 거리가 0이라 옆의 안내판을 똑바로 봐도 승강기가 뽑힌다
        x: e.door[0],
        y: eye.y,
        z: e.door[1],
        along: [e.nz, -e.nx],
        half: 0.4,
        reach: 2.6,
        facing: -1,
        act: () => ({
          label: text.lift,
          // 동마다 높이가 다른 건물에는 승강기가 서지 않는 층이 있다
          choices: b.levels
            .map((to, i) => ({ label: to.entry.name ?? text.floor(i + 1), run: () => ride(b, e, to) }))
            .filter((_, i) => b.levels[i] !== l && b.levels[i].entry.lift),
        }),
      })
    // 앉아 있는 동안에는 의자를 빼고 고른다. 제 의자는 거리가 0이라 앞의 화이트보드나 방의 불을 늘 이긴다
    const s = ctx.where.onFoot && !ctx.where.walking ? NO_SEATS : l.seats
    for (let i = 0; i < s.length; i += 4) {
      const [x, y, z, a] = [s[i], s[i + 1], s[i + 2], s[i + 3]]
      if (Math.hypot(x - eye.x, z - eye.z) > 0.75 || Math.abs(y - eye.y) > 1.2) continue
      // three의 y축 회전 a는 +x를 (cos a, -sin a)로 돌린다
      const run = () => {
        ctx.sound('sit')
        ctx.moveTo(new Vector3(x, y, z), new Vector3(x + Math.cos(a) * 3, y - 0.3, z - Math.sin(a) * 3), l.entry.y + EYE - y)
      }
      spots.push({ x, y, z, reach: 0.75, facing: -1, act: () => ({ label: text.sit, run }) })
    }
    const [ox, , oz] = b.entry.origin
    /** 벽 너머의 것은 고르지 않는다(복도에서 방 안의 화이트보드) */
    const seen = (t: Spot) => {
      if (t.bare || !l.nav) return true
      const [dx, dz] = reachTo(t, eye)
      return !hidden(l.nav.walls, eye.x - ox, eye.z - oz, eye.x - ox + dx, eye.z - oz + dz)
    }
    const best = pickTarget(spots, eye, gaze, (t) => seen(t) && t.act() !== null)
    const page = best?.reading?.()
    if ((reading = !!page)) return page?.note ? page : null
    const doing = best?.act() ?? lampOf(l, room)
    const note = pickTarget(l.fixtures?.notes ?? [], eye, gaze, seen)?.act()?.note
    return doing || note ? { label: '', ...doing, note } : null
  }
  const lampOf = (l: Level, r: RoomInfo | undefined): Prompt | null =>
    r && r.kind !== 'stair'
      ? {
          label: l.on[r.id] ? text.lampOff : text.lampOn,
          run: () => {
            l.on[r.id] = l.on[r.id] ? 0 : roomLamp(r.id)
            // 스위치의 자리는 자료에 없다. 가장 가까운 문 곁에 있다고 본다
            const far = (d: Door) => Math.hypot(d.x - eye.x, d.z - eye.z)
            const by = l.doors.reduce<Door | null>((a, d) => (a && far(a) <= far(d) ? a : d), null)
            ctx.sound('switch', by ? { x: by.x, y: by.y + 1.2, z: by.z } : undefined)
          },
        }
      : null

  const at = (x: number, z: number, margin: number, y: number) =>
    buildings.find(
      (b) =>
        x > b.entry.min[0] - margin && x < b.entry.max[0] + margin && z > b.entry.min[2] - margin && z < b.entry.max[2] + margin && near(b, x, z, margin, y),
    )
  /** 외곽선 안이거나 그 둘레 margin 안 */
  const near = (b: Building, x: number, z: number, margin: number, y: number) => {
    if (inside(ringAt(b, y), x, z)) return true
    const [px, pz] = pushOut(b.outline, x, z, margin)
    return px !== x || pz !== z
  }

  /** 방금 물은 걸음에서 디딜 바닥을 알았는지. 높이가 같다는 것만으로는 바닥을 알았는지 모른다 */
  let sure = false

  return {
    /** 방금의 walk가 건물 안의 바닥에 세웠거나 제자리에 붙들었으면 true */
    sure: () => sure,
    update(dt: number) {
      clock += dt
      // 문을 드나들 때 창이 한순간에 바뀌지 않게 노출과 비슷한 빠르기로 잇는다
      const peek = shared.room.peek
      const want = host ? 0 : ctx.night()
      peek.value += (want - peek.value) * (ctx.params.has('freeze') ? 1 : Math.min(1, dt * 2.5))
      ctx.camera.getWorldPosition(eye)
      if ((tick -= dt) <= 0) {
        tick = 0.25
        choose()
        host = buildings.find(
          (b) =>
            boxDistance(b.entry, eye) === 0 &&
            inside(ringAt(b, eye.y), eye.x, eye.z) &&
            !b.entry.open?.some((o) => eye.y > o.y0 - 1 && eye.y < o.y1 && inside(o.ring, eye.x, eye.z)),
        )
        locate()
      }
      for (const b of buildings) {
        for (const l of b.levels) {
          if (l.state !== 'ready') continue
          // 건물 안에서는 다른 층의 가구가 보이지 않는다(바닥에 가린다). 밖에서는 창 너머로 여러 층이 보인다.
          // 이웃 건물의 가구도 안에서는 뺀다. 두 겹의 창 너머라 알아보기 어려운데 원형마다 그리기가 늘어 체육관 안에서 4ms가 더 든다(M4 Pro)
          const seen = !host || l === floor
          if (l.field) {
            l.field.group.visible = seen
            if (l.field.group.visible) l.field.update(ctx.camera)
            if (l.glow) {
              l.glow.group.visible = l.field.group.visible
              if (l.glow.group.visible) l.glow.update(ctx.camera)
            }
          }
          if (l.fixtures) {
            l.fixtures.group.visible = seen
            l.fixtures.update(dt)
          }
          // 문은 다가가면 열리고 지나가면 닫힌다
          for (const d of l.doors) {
            const dist = Math.hypot(d.x - eye.x, d.z - eye.z)
            // 같은 층의 가까운 문만 그린다. 복도 하나에 문이 수십 개라 다 그리면 그리기 수가 크게 는다
            d.mesh.visible = dist < 30 && eye.y > d.y - 1 && eye.y < d.y + 3.5
            const want = dist < 2 && eye.y > d.y && eye.y < d.y + 2.6 ? 1 : 0
            if (d.open === want) continue
            if (d.open === 0 || d.open === 1) ctx.sound(want ? 'door' : 'doorClose', { x: d.x, y: d.y + 1, z: d.z })
            d.open += Math.sign(want - d.open) * Math.min(Math.abs(want - d.open), dt * 2.4)
            d.mesh.rotation.y = d.yaw + d.open * 1.48
          }
        }
      }
    },
    busy: () => loading > 0,
    async about(id: string): Promise<BuildingFacts | null> {
      const d = await directory()
      const fact = d?.facts[id]
      const mine = buildings.filter((b) => b.entry.id === id).sort((p, q) => q.levels.length - p.levels.length)
      if (!fact && !mine.length) return null
      return {
        ...(fact ?? { floors: mine[0].levels.length, basement: 0, gross: 0, src: 'guess' as const }),
        levels: (mine[0]?.levels ?? []).map((l, i) => {
          // 외곽선이 여럿인 시설은 같은 층의 방을 더한다
          const kinds = new Map<string, number>()
          for (const b of mine) for (const [name, n] of d?.floors[b.entry.key]?.[i] ?? []) kinds.set(name, (kinds.get(name) ?? 0) + n)
          return { name: l.entry.name ?? text.floor(i + 1), rooms: kindsLine([...kinds]), go: () => enter(mine[0], l) }
        }),
      }
    },
    /** 시선이 처음 닿는 건물과 거리(m). 앞을 가리는 것은 보지 않는다(lib/sight.ts) */
    pick(from: Vector3, dir: Vector3) {
      let best: { id: string; far: number } | null = null
      for (const b of buildings) {
        const t = rayPrism(b.entry.ring, b.entry.min[1], b.entry.max[1], from, dir)
        if (t !== null && t < (best?.far ?? Infinity)) best = { id: b.entry.id, far: t }
      }
      return best
    },
    /** 한 점을 품거나 reach(m) 안에서 가장 가까운 건물의 시설 번호. 외곽선 밖으로 내민 현관과 둥근 강당이 누구의 것인지 가린다 */
    owner(x: number, z: number, reach: number) {
      let best: string | null = null
      let low = reach
      for (const b of buildings) {
        const d = inside(b.entry.ring, x, z) ? 0 : wallDistance(b.outline, x, z)
        if (d < low) [low, best] = [d, b.entry.id]
      }
      return best
    },
    /** 카메라가 건물 안에 있는지 */
    indoors: () => !!host,
    /** 배 안인지. 배의 층에는 저마다 이름(주갑판, 선교)이 있다 */
    aboard: () => !!floor?.entry.name,
    /** 지금 있는 방 */
    room: () => room,
    prompt,
    /** 지금 있는 건물, 층, 방. 안내판을 읽는 동안에는 그 위를 가리지 않게 걷는다 */
    place: () =>
      host && floor && !reading
        ? text.place(
            host.entry.name,
            floor.entry.name ?? text.floor(host.levels.indexOf(floor) + 1),
            room && room.name !== floor.entry.name ? text.room(floor.numbers.get(room.id), room.name) : null,
          )
        : null,
    /** 건물(열쇠)의 층마다 창 너머를 그리는 판에 넘길 것: 받은 층이면 감춘다. mean = 구운 평균(하늘빛, 되비친 햇빛, 실내등) */
    levelOf(key: string, level: number) {
      const l = buildings.find((b) => b.entry.key === key)?.levels[level]
      return l && { mean: l.entry.mean, open: () => !l.shade.visible }
    },
    /** 걷는 사람을 벽 밖으로 밀고 디딘 바닥에 세운다. 건물 밖이면 그대로 돌려준다 */
    walk(from: Vector3, to: Vector3, feet = from.y - EYE) {
      const b = at(to.x, to.z, BODY, feet + 0.9)
      sure = !!b
      if (!b) return to
      const ready = b.levels.filter((l) => l.nav).map((l) => l.nav!)
      const [ox, , oz] = b.entry.origin
      if (!ready.length) {
        // 방을 받기 전에는 건물을 통째로 막는다. 이미 안에 있으면(설정을 바꿔 다시 연 직후) 제자리에서 기다린다
        if (inside(b.entry.ring, from.x, from.z)) return from.clone()
        sure = false
        const [x, z] = slide(b.outline, from.x, from.z, to.x, to.z, BODY)
        return to.clone().set(x, to.y, z)
      }
      // 발이 선 층. 그 층을 아직 받지 못했으면 기다린다(먼저 받은 아래층으로 떨어지지 않게)
      const mine = b.levels.find((l) => feet + 0.9 >= l.entry.y && feet + 0.9 < l.entry.y + l.entry.h)
      const within = inside(ringAt(b, feet + 0.9), to.x, to.z)
      if (mine && !mine.nav && within && feet < 5000) return from.clone()
      const here = mine?.nav
      const [x, z] = here ? slide(here.walls, from.x - ox, from.z - oz, to.x - ox, to.z - oz, BODY) : [to.x - ox, to.z - oz]
      const y = floorAt(ready, x, z, feet)
      // 디딜 바닥이 없거나, 아직 받지 못한 층을 건너뛴 아래 바닥뿐이면 떨어지지 않고 제자리에서 기다린다.
      // 받지 못한 층이 사이에 없으면 내려선다(날다가 지붕 위나 층 사이에서 걷기를 켠 경우. 기다리면 영영 못 움직인다)
      const skipped = y !== null && y < feet - 1.2 && b.levels.some((l) => !l.nav && l.entry.y > y && l.entry.y <= feet + 0.55)
      if (within && feet < 5000 && feet > b.entry.min[1] + 1.5 && (y === null || skipped)) return from.clone()
      sure = y !== null
      return to.clone().set(x + ox, y === null ? to.y : y + EYE, z + oz)
    },
  }
}
