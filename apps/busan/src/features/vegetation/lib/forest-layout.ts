import { packTilt } from '../../../shared/scene/instance-field'
import { leafLift } from './street-form'
import { encodeTint, farIndex, tileOrigin, type TreeBlock } from './tree-block'

export const CHUNK = 125
/** 한 조각의 한 변에 놓는 칸 수. 칸마다 많아야 한 그루라 가장 빽빽한 곳이 0.04그루/m2, 원본의 최소 거리 솎기를 거친 값과 같다 */
const SLOTS = 25
const PITCH = CHUNK / SLOTS
/** 숲의 수종 갈래(city의 forest-species와 같은 이름) */
export type Species = 'pine' | 'broadleaf' | 'bamboo'
/** 자리의 갈래를 정하는 식. edge = 마을 가까운 숲 가장자리인지. 덮개 재질과 같은 식을 받아 써야 한다 */
export type SpeciesAt = (x: number, z: number, edge: boolean) => Species

/**
 * 수종 갈래마다의 열 가지 섞음. 1차는 어디서나 곰솔 4, 참나무류 4, 느티 1, 전나무 1이었다.
 * 덮개 재질(city의 forest-species)이 같은 갈래로 색을 칠하므로, 솔숲의 덮개 밑에는 솔이 서야 한다.
 */
const MIX: Record<Species, string[]> = {
  pine: [
    'black_pine_a',
    'black_pine_b',
    'black_pine_c',
    'black_pine_a',
    'black_pine_b',
    'black_pine_c',
    'needle_a',
    'black_pine_a',
    'broadleaf_b',
    'black_pine_c',
  ],
  // 활엽수림에도 솔이 셋에 하나쯤 섞인다. 둥근 수관만 이어지면 산비탈이 꽃양배추처럼 보인다
  broadleaf: [
    'broadleaf_a',
    'black_pine_a',
    'broadleaf_c',
    'broadleaf_a',
    'black_pine_c',
    'broadleaf_c',
    'zelkova_a',
    'broadleaf_b',
    'black_pine_b',
    'needle_a',
  ],
  // 대나무 원형은 없다. 활엽수를 가늘고 길게 세워 밝은 연두로 칠한다(멀리서 본 대숲의 깃털 같은 윤곽)
  bamboo: [
    'broadleaf_b',
    'broadleaf_c',
    'broadleaf_b',
    'broadleaf_c',
    'broadleaf_b',
    'broadleaf_c',
    'broadleaf_b',
    'broadleaf_c',
    'broadleaf_b',
    'broadleaf_a',
  ],
}
/** 갈래마다의 모양(폭, 키의 배율)과 색 곱수 */
const FORM: Record<Species, { wide: number; tall: number; tint: [number, number, number] }> = {
  pine: { wide: 1.22, tall: 1, tint: [1.04, 1.04, 0.88] },
  broadleaf: { wide: 1.2, tall: 0.97, tint: [0.78, 0.8, 0.74] },
  bamboo: { wide: 0.7, tall: 1.12, tint: [1.2, 1.3, 0.85] },
}
/** 산마루와 공원에 드문드문 선 나무의 밝기. 가로수의 밝은 빛(tree-view.ts의 streetLook)을 받으므로, 그대로 두면 짙은 숲 앞에서 연두로 뜬다 */
const LONE_TONE = 0.68
/** 덮개 위로 솟아 멀리까지 남는 몫(원본의 중간 단계와 같은 비율) */
const CORE = 0.42
/** 숲 바닥의 덤불: 한 칸에 하나, 이 확률로 */
const SCRUB = 0.8
/** 숲에 선 나무라는 표시(tree-material.ts의 treeKind) */
const IN_FOREST = 128

/** 씨앗이 같으면 늘 같은 수열을 내는 난수(mulberry32). */
const randomFrom = (seed: number) => {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 밀도 그림 한 장(타일 하나). 0행이 북쪽, 255 = 0.06그루/m2 */
export interface DensityMap {
  id: string
  size: number
  map: Uint8Array
  /** 빈 비탈의 덤불 밀도(map과 같은 칸, 255 = 칸마다 하나). 옛 자료에는 없다 */
  scrub?: Uint8Array
  /** 학교와 단지에 줄지어 심은 나무: 나무마다 셋(타일 서쪽 끝에서 동으로, 북쪽 끝에서 남으로 0~65535 = 1000m, 필지 번호) */
  rows?: Uint16Array
}

/** 나무 종류의 번호표 */
export interface ForestKinds {
  trees: Record<Species, number[]>
  shrub: number
  species: SpeciesAt
  /** 필지가 고르는 나무(필지마다 한 종류가 주로 선다) */
  garden: number[][]
  /** 종류마다의 색 배율(street-form의 leafLift) */
  lift: number[]
}

/** 학교와 단지의 나무. 필지 번호로 하나를 고르고, 네 그루에 하나는 다른 종류다 */
const GARDEN = [
  ['zelkova_a', 'zelkova_b'],
  ['cherry_a', 'cherry_b'],
  ['ginkgo_a', 'ginkgo_b'],
  ['camphor_a', 'camphor_b'],
  ['broadleaf_a', 'broadleaf_c'],
  ['black_pine_a', 'black_pine_b'],
  ['holly_a', 'holly_b'],
]

/** 이보다 성긴 칸에는 도시의 덮개가 없다(tile_ground.py의 forest()가 최대 밀도의 22%부터 덮개를 씌운다) */
const COVERED = 56

/**
 * 조각의 나무를 나눠 심는다. 보이는 거리가 저마다 다르다.
 * lone = 덮개 없이 드문드문 선 나무(멀리까지 필요하다), dense = 덮개가 있는 숲, scrub = 빈 비탈의 덤불, rows = 학교와 단지에 줄지어 심은 나무
 */
export type Part = 'lone' | 'dense' | 'scrub' | 'rows'

/** 조각에 그 갈래의 나무가 설 칸이 있는지. 멀리까지 도는 갈래에서 빈 조각을 심어 보지 않게 한다 */
export const holds = ({ map, scrub, rows, size: n }: DensityMap, cx: number, cz: number, part: Part) => {
  const per = CHUNK / 1000
  const [i, j] = [((cx % 8) + 8) % 8, ((cz % 8) + 8) % 8]
  if (part === 'rows') {
    for (let k = 0; rows && k < rows.length; k += 3) if (Math.floor((rows[k] / 65536) * 8) === i && Math.floor((rows[k + 1] / 65536) * 8) === j) return true
    return false
  }
  const cells = part === 'scrub' ? scrub : map
  if (!cells) return false
  const span = Math.ceil(per * n)
  for (let r = Math.floor(j * per * n), end = r + span; r < end; r++)
    for (let c = Math.floor(i * per * n), stop = c + span; c < stop; c++) {
      const v = cells[r * n + c]
      if (v && (part === 'scrub' || v < COVERED === (part === 'lone'))) return true
    }
  return false
}

export const forestKinds = (names: string[], species: SpeciesAt): ForestKinds => ({
  species,
  trees: {
    pine: MIX.pine.map((n) => names.indexOf(n)),
    broadleaf: MIX.broadleaf.map((n) => names.indexOf(n)),
    bamboo: MIX.bamboo.map((n) => names.indexOf(n)),
  },
  shrub: names.indexOf('shrub_a'),
  lift: names.map(leafLift),
  garden: GARDEN.map((g) => g.map((n) => names.indexOf(n)).filter((i) => i >= 0)).filter((g) => g.length > 0),
})

/** 숲 가장자리에서 이만큼(칸) 안쪽까지를 마을 가까운 숲으로 본다. 대숲이 서는 자리다 */
const FRINGE = 12

/** 둘레 여덟 방향으로 FRINGE칸 떨어진 곳에 숲이 아닌 칸이 있는지 */
const nearEdge = ({ map, size: n }: DensityMap, row: number, col: number) => {
  for (const [dr, dc] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-0.7, -0.7],
    [-0.7, 0.7],
    [0.7, -0.7],
    [0.7, 0.7],
  ]) {
    const r = Math.round(row + dr * FRINGE)
    const c = Math.round(col + dc * FRINGE)
    if (r >= 0 && c >= 0 && r < n && c < n && map[r * n + c] < COVERED) return true
  }
  return false
}

/** 숲 가장자리인가. 여기 선 나무는 모두 멀리까지 남겨 덮개의 톱니 같은 테두리를 가린다 */
const isEdge = ({ map, size: n }: DensityMap, row: number, col: number) => {
  const at = (r: number, c: number) => (r < 0 || c < 0 || r >= n || c >= n ? 255 : map[r * n + c])
  return Math.min(at(row - 2, col), at(row + 2, col), at(row, col - 2), at(row, col + 2)) < COVERED
}

const emptyBlock = (max: number): TreeBlock => ({
  count: 0,
  kind: new Uint16Array(max),
  far: new Uint16Array(max),
  pos: new Float32Array(max * 4),
  scale: new Float32Array(max * 4),
  color: new Uint8Array(max * 4),
})

const seedOf = (cx: number, cz: number, salt: number) => (cx + 512) * 4099 + (cz + 512) * 131071 + salt * 7919

/** 빈 비탈의 덤불. 넷에 하나는 덤불보다 큰 어린 활엽수라 같은 둥근 덩어리만 늘어서지 않는다 */
const plantScrub = (
  tile: DensityMap,
  cx: number,
  cz: number,
  kinds: ForestKinds,
  groundAt: (x: number, z: number) => number,
  brush: number,
): TreeBlock | null => {
  const { scrub, size: n } = tile
  if (!scrub) return null
  const o = tileOrigin(tile.id)
  const rnd = randomFrom(seedOf(cx, cz, 1))
  const b = emptyBlock(SLOTS * SLOTS)
  const far = farIndex('bush')
  for (let s = 0; s < SLOTS * SLOTS; s++) {
    const r = Array.from({ length: 9 }, rnd)
    const x = cx * CHUNK + ((s % SLOTS) + r[0]) * PITCH
    const z = cz * CHUNK + (Math.floor(s / SLOTS) + r[1]) * PITCH
    const col = Math.min(n - 1, Math.max(0, Math.floor(((x - o.x) / 1000) * n)))
    const row = Math.min(n - 1, Math.max(0, Math.floor(((z - (o.z - 1000)) / 1000) * n)))
    if (r[2] * 255 >= scrub[row * n + col] * brush) continue
    const i = b.count++
    const sapling = r[3] < 0.25
    const k = sapling ? 0.26 + r[4] * 0.22 : 0.8 + r[4] ** 2 * 1.9
    const wide = k * (sapling ? 1.05 : 1.25 + r[5] * 0.5)
    b.kind[i] = sapling ? kinds.trees.broadleaf[Math.floor(r[6] * kinds.trees.broadleaf.length)] : kinds.shrub
    b.far[i] = far
    b.pos.set([x, groundAt(x, z) - 0.12, z, r[7] * 2 * Math.PI], i * 4)
    b.scale.set([wide, k, wide, packTilt(Math.round((r[5] - 0.5) * 6), Math.round((r[6] - 0.5) * 6))], i * 4)
    // 마른 풀빛에서 짙은 초록까지
    const dry = r[8] ** 2
    const light = 1.15 + r[5] * 0.45
    b.color.set([...encodeTint(light * (1 + dry * 0.5), light * (1 + dry * 0.22), light * (0.9 - dry * 0.1)), b.kind[i]], i * 4)
  }
  return b.count ? b : null
}

/** 학교와 단지의 나무. 자리는 자료가 정하고 종류와 크기만 여기서 고른다 */
const plantRows = (tile: DensityMap, cx: number, cz: number, kinds: ForestKinds, groundAt: (x: number, z: number) => number): TreeBlock | null => {
  const { rows } = tile
  if (!rows?.length || !kinds.garden.length) return null
  const o = tileOrigin(tile.id)
  const at: number[] = []
  for (let k = 0; k < rows.length; k += 3) {
    const x = o.x + (rows[k] / 65535) * 1000
    const z = o.z - 1000 + (rows[k + 1] / 65535) * 1000
    if (Math.floor(x / CHUNK) === cx && Math.floor(z / CHUNK) === cz) at.push(x, z, rows[k + 2])
  }
  if (!at.length) return null
  const b = emptyBlock(at.length / 3)
  const rnd = randomFrom(seedOf(cx, cz, 2))
  const far = farIndex('lone')
  for (let k = 0; k < at.length; k += 3) {
    const r = Array.from({ length: 7 }, rnd)
    const [x, z, parcel] = [at[k], at[k + 1], at[k + 2]]
    const i = b.count++
    const main = kinds.garden[parcel % kinds.garden.length]
    const other = kinds.garden[Math.floor(r[0] * kinds.garden.length)]
    const pick = r[1] < 0.25 ? other : main
    const tall = 0.62 + (((parcel >> 4) % 16) / 16) * 0.18 + r[2] * 0.26
    const wide = tall * (0.78 + r[3] * 0.26)
    const light = 0.8 + r[4] * 0.36
    b.kind[i] = pick[Math.floor(r[5] * pick.length)]
    b.far[i] = far
    b.pos.set([x, groundAt(x, z) - 0.08, z, r[6] * 2 * Math.PI], i * 4)
    b.scale.set([wide, tall, wide, packTilt(Math.round((r[3] - 0.5) * 3), Math.round((r[4] - 0.5) * 3))], i * 4)
    const c = light * kinds.lift[b.kind[i]]
    b.color.set([...encodeTint(c, c, c), b.kind[i]], i * 4)
  }
  // 가로수처럼 가까운 단계의 형상이 그림자를 드리운다
  return { ...b, street: true }
}

/** 조각(125m) 하나의 나무 가운데 한 갈래. cx, cz는 세계 좌표를 CHUNK로 나눈 번호이고, 같은 조각은 늘 같은 나무를 낸다. */
export const plantChunk = (
  tile: DensityMap,
  cx: number,
  cz: number,
  kinds: ForestKinds,
  groundAt: (x: number, z: number) => number,
  part: Part,
  brush = 1,
): TreeBlock | null => {
  if (part === 'scrub') return plantScrub(tile, cx, cz, kinds, groundAt, brush)
  if (part === 'rows') return plantRows(tile, cx, cz, kinds, groundAt)
  const o = tileOrigin(tile.id)
  const rnd = randomFrom(seedOf(cx, cz, 0))
  const slots = SLOTS * SLOTS
  const max = slots * 2
  const b = emptyBlock(max)
  const core = farIndex('core')
  const fill = farIndex('fill')
  const scrub = farIndex('scrub')
  const lone = farIndex('lone')
  for (let s = 0; s < max; s++) {
    // 건너뛰는 칸도 난수를 같은 개수만큼 써야 밀도를 고쳐도 다른 나무가 자리를 옮기지 않는다
    const r = Array.from({ length: 10 }, rnd)
    const low = s >= slots
    const x = cx * CHUNK + ((s % SLOTS) + 0.5 + (r[0] - 0.5) * 0.92) * PITCH
    const z = cz * CHUNK + ((Math.floor(s / SLOTS) % SLOTS) + 0.5 + (r[1] - 0.5) * 0.92) * PITCH
    const col = Math.min(tile.size - 1, Math.max(0, Math.floor(((x - o.x) / 1000) * tile.size)))
    const row = Math.min(tile.size - 1, Math.max(0, Math.floor(((z - (o.z - 1000)) / 1000) * tile.size)))
    const density = tile.map[row * tile.size + col]
    if (r[2] * 255 >= density * (low ? SCRUB * brush : 1) || density < COVERED !== (part === 'lone')) continue
    const i = b.count++
    const species = low ? 'broadleaf' : kinds.species(x, z, part === 'dense' && nearEdge(tile, row, col))
    const form = FORM[species]
    const kind = low ? kinds.shrub : kinds.trees[species][Math.floor(r[3] * kinds.trees[species].length)]
    const k = low ? 0.9 + r[4] * 1.5 : 0.78 + r[4] * 0.67
    // 덤불은 키가 낮아 숲의 높이 그늘을 그대로 걸면 새까매진다. 대신 고르게 어둡게 한다
    // 숲 속 나무는 밝기 차를 좁혀야 낱낱의 공이 아니라 이어진 덮개로 읽힌다
    const light = (part === 'dense' && !low ? 0.82 + r[5] * 0.34 : (0.72 + r[5] * 0.5) * LONE_TONE) * (low ? 0.6 : 1)
    b.kind[i] = kind
    b.far[i] = low ? scrub : part === 'lone' ? lone : r[6] < CORE || isEdge(tile, row, col) ? core : fill
    b.pos.set([x, groundAt(x, z) - 0.15, z, r[7] * 2 * Math.PI], i * 4)
    b.scale.set(
      [
        k * (low ? 1.3 : form.wide),
        k * (0.94 + r[8] * 0.14) * form.tall,
        k * (low ? 1.3 : form.wide),
        packTilt(Math.round((r[8] - 0.5) * 4), Math.round((r[9] - 0.5) * 4)),
      ],
      i * 4,
    )
    // 드문드문 선 나무는 옆이 트여 있다. 숲의 그늘을 걸면 공원의 나무가 밑동까지 검다
    b.color.set([...encodeTint(light * form.tint[0], light * form.tint[1], light * form.tint[2]), kind + (low || part === 'lone' ? 0 : IN_FOREST)], i * 4)
  }
  return b.count ? b : null
}
