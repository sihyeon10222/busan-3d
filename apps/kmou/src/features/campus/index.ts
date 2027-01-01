import { BufferGeometry, Group, Mesh, Vector3, type Material } from 'three/webgpu'
import type { Container } from '../../shared/lib/container'
import { EYE, type CreateFeature } from '../../shared/lib/feature'
import { Pace } from '../../shared/lib/pace'
import { discard } from '../../shared/scene/release-uploaded'
import { loadBin, loadJson, loadPixels } from '../../shared/lib/loader'
import { buildGeometry } from './lib/building-geometry'
import { createStainMaterial } from './lib/facade'
import { createFittings } from './lib/fittings'
import { areaOf, createGroundSurface, roomFloor } from './lib/footing'
import { createDecals } from './lib/decals'
import { createGroundMaterial } from './lib/ground-material'
import { createGroundMap } from './lib/ground-map'
import { createFacadeGlass } from './lib/glass'
import { createInteriors } from './lib/interiors'
import { text } from './lib/messages'
import { createProps } from './lib/props'
import { createShipWalk, type ShipHead } from './lib/ships'
import { createNightGlow } from './lib/sheets'
import { createSight } from './lib/sight'
import { createSolid } from './lib/solid'
import {
  createEmitMaterial,
  createGlassMaterial,
  createLampGlowMaterial,
  createRoomLight,
  createSurfaceMaterial,
  layered,
  nightWindow,
  type MaterialInfo,
} from './lib/materials'
import { createSceneMirror } from './lib/reflection'
import { createWindowMaterial } from './lib/room-box'

/** 건물의 가까운 판을 받는 거리(m). 품질 배율이 곱해진다. 이보다 멀면 창틀과 창턱이 한 화소가 안 된다 */
const REACH = 520
/** 잔 설비와 벽의 얼룩을 받는 거리(m). 홈통과 방범창은 이보다 멀면 한 화소가 안 된다 */
const KIT_REACH = 230
/** 배의 잔 장비를 받는 거리(m, 배의 한가운데에서). 배가 130m라 더 멀리서부터 받는다 */
const SHIP_REACH = 300
/** 건물에 붙은 덩어리가 외곽선 밖으로 내미는 가장 먼 거리(m). 해사대학관의 기둥 정면과 계단이 가장 멀다 */
const JUT = 14

interface CellEntry {
  file: string
  /** 잔 설비와 얼룩. 없는 칸도 있다 */
  kit?: string
  origin: number[]
  min: number[]
  max: number[]
}
/** 칸 하나의 창 너머: 통째로 한 장과, 받은 층이 생기면 대신 쓰는 층마다의 조각 */
interface RoomPanes {
  whole: Mesh
  parts: { mesh: Mesh; open: () => boolean }[]
}
/** 층 하나의 창 너머(scripts/build_buildings.py의 rooms): 건물의 열쇠, 층, 색인의 구간 */
interface RoomRun {
  key: string
  level: number
  start: number
  count: number
}

/** 캠퍼스의 땅과 건물. 외부는 256m 칸마다 받아 붙이고, 방은 다가간 건물의 가까운 층만 받는다(lib/interiors). */
export const create: CreateFeature = async (ctx) => {
  const size = ctx.quality.smallTextures ? 512 : 1024
  const [cells, table, color, detail] = await Promise.all([
    loadJson<{ cells: CellEntry[] }>('campus/cells.json'),
    loadJson<{ materials: MaterialInfo[]; layers: string[]; cols: number }>('campus/materials.json'),
    loadPixels(`campus/tex_a_${size}.webp`),
    loadPixels(`campus/tex_n_${size}.webp`),
  ])
  const room = createRoomLight()
  const maps = { color: layered(color, table.layers.length, table.cols, true), detail: layered(detail, table.layers.length, table.cols, false) }
  const surface = createSurfaceMaterial(table.materials, maps, ctx)
  const { fittings: rich, mirrorSteps } = ctx.quality
  const mirror = await createSceneMirror(ctx, mirrorSteps)
  const pane = createFacadeGlass(ctx, mirror, room)
  const window = createWindowMaterial(ctx, mirror, room, nightWindow, true)
  const behind = createWindowMaterial(ctx, mirror, room, nightWindow, false)
  const stain = rich ? createStainMaterial(await loadPixels('campus/stains.webp'), KIT_REACH * ctx.quality.distance) : null
  const nightGlow = createNightGlow()
  const glass = createGlassMaterial(ctx)
  const emit = createEmitMaterial(room)
  const root = new Group()
  root.name = 'campus'
  /** 묶음 하나(건물, 칸, 지면)의 형상을 재질에 물려 붙인다. 유리는 불투명한 것을 다 그린 뒤에 그린다 */
  const attach = (c: Container, name: string, parts: (readonly [string, Material, boolean])[]) => {
    const g = new Group()
    g.name = `campus-${name}`
    g.position.fromArray(c.head.origin as number[])
    for (const [prefix, material, shadow] of parts) {
      const geometry = buildGeometry(c, prefix)
      if (!geometry) continue
      const mesh = new Mesh(geometry, material)
      mesh.name = `campus-${name}-${prefix}`
      mesh.castShadow = shadow
      mesh.receiveShadow = prefix === 's'
      if (prefix === 'g') mesh.renderOrder = 8
      if (prefix === 'd') mesh.renderOrder = 6
      g.add(mesh)
    }
    root.add(g)
    return g
  }
  // 땅은 처음부터 있어야 한다
  const land = await loadBin('campus/ground.bin')
  const floor = attach(land, 'ground', [['s', createGroundMaterial(table.materials, maps, ctx), true]])
  // 풀이 읽는, 위에서 내려다본 땅
  const groundMap = ctx.quality.grass > 0 ? createGroundMap(ctx.renderer, (floor.children[0] as Mesh).geometry, table.materials, ctx.groundAt) : null
  const groundSurface = createGroundSurface(land)
  root.add(await createDecals(ctx))
  // 앵커탑, 로터리의 닻, 운동장의 줄, 부두의 물건
  const sights = await loadBin('campus/sights.bin')
  attach(sights, 'sights', [['s', surface, true]])
  const interiors = await createInteriors(ctx, { room, glass, emit, root })
  const solid = createSolid(
    Float32Array.from([...((await loadBin('campus/walls.bin')).data.w_seg as Float32Array), ...(sights.data.w_seg as Float32Array)]),
    0.3,
  )
  // 실습선: 부두에 댄 두 척. 현문 사다리로 갑판에 오른다
  const shipBin = await loadBin('campus/ships.bin')
  const hulls = attach(shipBin, 'ships', [
    ['s', surface, true],
    ['g', pane, false],
    ['e', nightGlow, false],
  ])
  const ships = createShipWalk(shipBin.head.origin as number[], shipBin.head.ships as ShipHead[], ctx.groundAt)
  const props = await createProps(ctx, { solid: createSurfaceMaterial(table.materials, maps, ctx, true), glow: createLampGlowMaterial(), root })

  const [sx, , sz] = shipBin.head.origin as number[]
  for (const s of shipBin.head.ships as ShipHead[]) props.addLamps(s.lamps.map(([x, z, y, power]) => [x + sx, y, z + sz, power]))

  const fittings = await createFittings(ctx, {
    solid: createSurfaceMaterial(table.materials, maps, ctx, true, true),
    glow: createLampGlowMaterial(),
    root,
  })
  props.addLamps(fittings.lamps)

  /** 방을 받지 않은 층의 창 너머. 층마다 색인의 구간만 다른 형상을 만들어, 그 층의 방을 받으면 감춘다 */
  const attachRooms = (c: Container, g: Group): RoomPanes | null => {
    const all = buildGeometry(c, 'r')
    if (!all) return null
    const mat = all.getAttribute('mat').array as Uint8Array
    const index = all.index!.array
    const parts = (c.head.rooms as RoomRun[]).flatMap((run) => {
      const level = interiors.levelOf(run.key, run.level)
      if (!level) return []
      // 그 층의 구운 평균을 제곱근으로 실어 보낸다. 방을 받는 순간 밝기가 튀지 않게 한다
      for (let i = run.start; i < run.start + run.count; i++) {
        mat[index[i] * 4 + 2] = Math.round(Math.sqrt(Math.min(1, level.mean[0])) * 255)
        mat[index[i] * 4 + 3] = Math.round(Math.sqrt(Math.min(1, level.mean[2])) * 255)
      }
      const part = new BufferGeometry()
      for (const [k, a] of Object.entries(all.attributes)) part.setAttribute(k, a)
      part.setIndex(all.index)
      part.setDrawRange(run.start, run.count)
      part.boundingSphere = all.boundingSphere
      part.boundingBox = all.boundingBox
      const mesh = new Mesh(part, behind)
      mesh.name = `campus-room-${run.key}-${run.level}`
      mesh.visible = false
      mesh.castShadow = true
      g.add(mesh)
      return [{ mesh, open: level.open }]
    })
    // 받은 층이 없으면 한 장으로 그린다. 층마다 그리면 그림자까지 그리기가 200번 넘게 는다.
    // 그림자를 드리우지 않으면 낮은 해가 빈 층의 창을 앞뒤로 꿰뚫어, 건물 그늘 속의 잔디에 창 모양의 빛이 진다
    const whole = new Mesh(all, behind)
    whole.name = 'campus-rooms-closed'
    whole.castShadow = true
    g.add(whole)
    return { whole, parts }
  }

  // 건물: 멀리서 보는 가벼운 판은 처음에 통째로 받고, 가까운 판(창틀, 창턱, 옥상 물건)은 다가간 칸만 받는다.
  // 전부 받으면 11MB에 삼각형 320만이라 처음 받는 양과 그리는 시간이 모두 넘친다
  const far = await loadBin('campus/far.bin')
  const blocks = cells.cells.map((entry, k) => {
    const coarse = new Group()
    coarse.name = `campus-far-${k}`
    coarse.position.fromArray(entry.origin)
    for (const [tag, material] of [
      ['s', surface],
      ['w', window],
    ] as const) {
      const geometry = buildGeometry(far, `c${k}${tag}`)
      if (!geometry) continue
      const mesh = new Mesh(geometry, material)
      mesh.name = `campus-far-${k}-${tag}`
      mesh.castShadow = mesh.receiveShadow = tag === 's'
      coarse.add(mesh)
    }
    root.add(coarse)
    return {
      entry,
      coarse,
      fine: null as Group | null,
      loading: false,
      kit: null as Group | null,
      kitLoading: false,
      /** 받지 못한 횟수와, 다시 받아 볼 시각(ms) */
      fails: 0,
      again: 0,
      rooms: null as RoomPanes | null,
    }
  })
  const berth = { rooms: attachRooms(shipBin, hulls), kit: null as Group | null, loading: false }
  let pending = 0
  /** 내린 칸을 버리는 데 한 프레임에 쓰는 몫(ms) */
  const sweep = new Pace(2)
  const eye = new Vector3()
  const look = new Vector3()
  /** 걷는 사람이 방금 디딘 바닥(자리와 높이). 건물과 배 안에서만 안다 */
  let stood: { x: number; z: number; y: number } | null = null
  let tick = 0
  const reach = REACH * ctx.quality.distance
  /** 배의 잔 장비(닻, 계선주, 눈금)와 녹 자국은 배에 다가갔을 때 받는다. 한 번 받으면 두 척뿐이라 그대로 둔다 */
  const streamShips = () => {
    if (berth.kit || berth.loading || pending > 1) return
    if (!ships.centres.some((c) => Math.hypot(c.x - eye.x, c.z - eye.z) < SHIP_REACH * ctx.quality.distance)) return
    berth.loading = true
    pending++
    void loadBin('campus/shipkit.bin')
      .then((c) => {
        berth.kit = attach(c, 'shipkit', [['s', surface, true], ['e', nightGlow, false], ...(stain ? ([['d', stain, false]] as const) : [])])
      })
      .catch((e: unknown) => console.error('배의 잔 장비를 받지 못함', e))
      .finally(() => pending--)
  }
  /** 받지 못한 칸을 쉬지 않고 다시 부르지 않는다. 실패할 때마다 두 배로 쉰다(1분까지) */
  const failed = (b: { fails: number; again: number }, what: string, e: unknown) => {
    console.error(what, e)
    b.again = performance.now() + Math.min(60, 2 ** ++b.fails) * 1000
  }
  const stream = () => {
    const now = performance.now()
    for (const b of blocks) {
      const { min, max } = b.entry
      const d = Math.hypot(
        Math.max(min[0] - eye.x, 0, eye.x - max[0]),
        Math.max(min[1] - eye.y, 0, eye.y - max[1]),
        Math.max(min[2] - eye.z, 0, eye.z - max[2]),
      )
      // 등 뒤의 칸은 가까이 있을 때만 받는다(돌아보면 그때 받는다). 처음 화면이 보지도 않는 칸을 받지 않게 한다
      const ahead = (((min[0] + max[0]) / 2 - eye.x) * look.x + ((min[2] + max[2]) / 2 - eye.z) * look.z) / (Math.hypot(look.x, look.z) || 1)
      if (d < reach && (ahead > -60 || d < 120) && !b.fine && !b.loading && now >= b.again && pending < 2) {
        b.loading = true
        pending++
        void loadBin(b.entry.file, true)
          .then((c) => {
            b.fine = attach(c, b.entry.file.slice(7, -4), [
              ['s', surface, true],
              // 창 구멍을 막아야 해가 빈 건물을 꿰뚫어 그늘 속에 창 모양의 빛이 지지 않는다
              ['w', window, true],
              ['g', pane, false],
              ...(stain ? ([['d', stain, false]] as const) : []),
            ])
            b.rooms = attachRooms(c, b.fine)
            b.coarse.visible = false
            b.fails = 0
          })
          .catch((e: unknown) => failed(b, '캠퍼스 자료를 받지 못함', e))
          .finally(() => {
            b.loading = false
            pending--
          })
      } else if (d > reach * 1.3 && b.fine) {
        // 멀어진 칸은 내리고 가벼운 판으로 되돌린다
        root.remove(b.fine)
        void discard(b.fine, sweep)
        b.fine = null
        b.rooms = null
        b.coarse.visible = true
      }
      if (!stain || !b.entry.kit) continue
      const near = KIT_REACH * ctx.quality.distance
      if (d < near && b.fine && !b.kit && !b.kitLoading && now >= b.again && pending < 2) {
        b.kitLoading = true
        pending++
        void loadBin(b.entry.kit, true)
          .then((c) => {
            b.kit = attach(c, b.entry.kit!.slice(7, -4), [
              // 홈통과 난간의 그림자는 그림자 그리기를 셋이나 늘린다. 중간 단계에서는 뺀다
              ['s', surface, ctx.quality.distance >= 1],
              ['d', stain, false],
              ['e', nightGlow, false],
            ])
          })
          .catch((e: unknown) => failed(b, '건물의 잔 설비를 받지 못함', e))
          .finally(() => {
            b.kitLoading = false
            pending--
          })
      } else if (d > near * 1.3 && b.kit) {
        root.remove(b.kit)
        void discard(b.kit, sweep)
        b.kit = null
      }
    }
  }
  ctx.scene.add(root)
  const sight = createSight(
    ctx.groundAt,
    cells.cells.map((c) => c.origin),
  )
  return {
    name: 'campus',
    update(dt) {
      groundMap?.update(ctx.camera.position)
      interiors.update(dt)
      props.update(dt)
      fittings.update()
      // 방을 받거나 내린 바로 그 프레임에 바꾼다. 늦으면 창 하나가 한순간 빈다
      for (const b of [...blocks, berth]) {
        if (!b.rooms) continue
        const some = b.rooms.parts.some((r) => r.open())
        b.rooms.whole.visible = !some
        for (const r of b.rooms.parts) r.mesh.visible = some && !r.open()
      }
      if ((tick -= dt) > 0) return
      tick = 0.25
      ctx.camera.getWorldPosition(eye)
      ctx.camera.getWorldDirection(look)
      stream()
      streamShips()
      if (berth.kit) berth.kit.visible = ships.centres.some((c) => Math.hypot(c.x - eye.x, c.z - eye.z) < SHIP_REACH * 1.4 * ctx.quality.distance)
      ships.centres.forEach((at, i) => ctx.soundLoop('ship', at, 1, i))
    },
    busy: () => pending > 0 || interiors.busy(),
    walk(from, to) {
      // 발 높이: 카메라는 바닥을 부드럽게 따라가느라 늦는다(뛰면 한 턱을 넘게 늦어 계단에서 멈춘다). 방금 디딘 바닥을 알면 그 값을 쓴다
      const probe = from.y > 5000
      const feet = !probe && stood && Math.hypot(from.x - stood.x, from.z - stood.z) < 1.5 && Math.abs(from.y - EYE - stood.y) < 1.6 ? stood.y : from.y - EYE
      const remember = (p: Vector3) => {
        // 제자리에서 기다리라는 답이면 그대로 둔다. 그때의 높이는 늦게 따라오는 카메라의 것이라, 적어 두면 발밑의 계단을 다시 못 딛는다
        if (probe || (p.x === from.x && p.z === from.z && p.y === from.y)) return p
        stood = p.y === to.y ? null : { x: p.x, z: p.z, y: p.y - EYE }
        return p
      }
      // 거주구와 선교는 건물처럼 층 파일이 안다. 디딜 바닥을 아는 쪽이 먼저고, 갑판은 그다음이다
      const q = interiors.walk(from, to, feet)
      if (!interiors.sure()) {
        const deck = ships.walk(from, q, feet)
        if (deck) return remember(deck)
      }
      const p = remember(q)
      // 방이 있는 건물은 제 벽으로 이미 막았다. 나머지 건물의 외벽에 막힌다
      const [x, z] = solid(from.x, from.z, p.x, p.z)
      return x === p.x && z === p.z ? p : p.clone().set(x, p.y, z)
    },
    indoors: () => interiors.indoors(),
    room() {
      const r = interiors.room()
      if (r) return { kind: r.kind, area: areaOf(r.poly), height: r.h }
      return props.riding() ? { kind: 'bus', area: 26, height: 2.2 } : null
    },
    surface() {
      // 방이 먼저다. 배에서 건물로 곧장 옮겨 가면 갑판은 떠난 것을 모른다
      const r = interiors.room()
      if (r) return roomFloor(r.kind, interiors.aboard(), r.floor)
      if (ships.standing()) return 'deck'
      ctx.camera.getWorldPosition(eye)
      return interiors.indoors() ? null : groundSurface(eye.x, eye.z)
    },
    prompt: () => interiors.prompt() ?? props.prompt(),
    about: (id) => interiors.about(id),
    async pick(from, dir) {
      const hit = interiors.pick(from, dir)
      if (!hit) return null
      const first = await sight(from, dir, hit.far)
      if (typeof first === 'string') return first === 'open' ? hit.id : null
      // 먼저 닿은 벽이 그 건물의 외곽선 밖으로 내민 덩어리(기둥 현관, 둥근 강당)면 그 건물을 누른 것이다
      return interiors.owner(first.x, first.z, JUT) === hit.id ? hit.id : null
    },
    place: () => interiors.place() ?? ships.aboard() ?? (props.riding() ? text.onBus : null),
    setLamps(on) {
      room.lamps.value = on ? 1 : 0
    },
  }
}
