import { BufferAttribute, BufferGeometry, Box3, Mesh, Sphere, Vector3, type Material } from 'three/webgpu'
import type { Container, SectionArray } from '../../../shared/lib/container'
import { device } from '../../../shared/lib/device'
import type { Pace } from '../../../shared/lib/pace'
import { PAD, SPAN } from './vertex'

/**
 * 휴대폰 단계에서 합친 묶음의 위치를 담는 한 칸(m). 모든 묶음의 원점을 이 칸의 배수에 두어, 맞붙은 면(벽과 간판)이 같은 자리로 반올림된다.
 * 65535칸이 655m라 500m 묶음에 블록 밖으로 나온 것까지 담긴다
 */
const COARSE = 0.01

/** 묶음 이름으로 재질을 찾는 것(materials.ts의 MaterialShelf). */
export interface MaterialSource {
  get(group: string): Material
}

/** 자료의 묶음 하나. kind는 scripts/web/zone_names.py의 group */
interface Part {
  kind: string
  start: number
  count: number
  min: number[]
  max: number[]
}

/** 바닥은 먼저, 비치는 것은 나중에 그린다. 표에 없는 묶음은 0 */
const ORDER: Record<string, number> = {
  road: 1,
  road2: 1,
  paver: 1,
  ground: 1,
  sand: 1,
  sett: 1,
  slab: 1,
  lawn: 1,
  park: 1,
  deck: 1,
  cliff: 1,
  tide: 2,
  decal: 3,
  glass: 4,
}

const names: Record<string, string> = { pos: 'position', nrm: 'normal', uv: 'uv', col: 'col', par: 'par' }

const attribute = (a: SectionArray, comps: number) => new BufferAttribute(a as Uint8Array, comps, true)

/** 블록의 양자화 원점(three 세계 좌표). 땅이 높은 블록은 밑면이 lift만큼 올라가 있다 */
const originOf = (c: Container): [number, number, number] => {
  const [bx, by] = c.head.block as number[]
  const s = c.head.size as number
  return [bx * s - PAD[0], ((c.head.lift as number | undefined) ?? 0) - PAD[1], -(by + 1) * s - PAD[2]]
}

/** 자료에 실제로 들어 있는 묶음들 */
export const groupsIn = (blocks: Container[]) => new Set(blocks.flatMap((c) => ((c.head.b_groups as Part[] | undefined) ?? []).map((q) => q.kind)))

/** 한 칸(zone_soup.py의 Bag.write)을 재질마다 메시 하나로 만든다. */
export const buildBlock = (c: Container, materials: MaterialSource) => {
  const origin = new Vector3(...originOf(c))
  const attrs = c.head.sections.filter((s) => s.name !== 'b_idx').map((s) => [names[s.name.slice(2)], attribute(c.data[s.name], s.comps)] as const)
  const index = new BufferAttribute(c.data.b_idx, 1)
  const out: Mesh[] = []
  for (const q of c.head.b_groups as Part[]) {
    const geo = new BufferGeometry()
    for (const [name, a] of attrs) geo.setAttribute(name, a)
    geo.setAttribute('surface', geo.getAttribute('position'))
    geo.setIndex(index)
    geo.setDrawRange(q.start, q.count)
    geo.boundingBox = new Box3(new Vector3(...q.min).sub(origin).divideScalar(SPAN), new Vector3(...q.max).sub(origin).divideScalar(SPAN))
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new Sphere())
    const m = new Mesh(geo, materials.get(q.kind))
    m.name = `zone-${q.kind}`
    m.position.copy(origin)
    m.scale.setScalar(SPAN)
    m.matrixAutoUpdate = false
    m.updateMatrix()
    m.receiveShadow = true
    m.renderOrder = ORDER[q.kind] ?? 0
    out.push(m)
  }
  return out
}

/** 합친 묶음 한 칸의 크기(m). 그리기 한 번에 CPU가 8us쯤 들어, 화면 밖 정점이 조금 늘더라도 크게 묶는 쪽이 싸다 */
const REGION = 500
/** 구역 상자의 한가운데에서 넷으로 나눈다. */
export const regionOf = (x: number, y: number, center: [number, number]) => `${Math.floor((x - center[0]) / REGION)}_${Math.floor((y - center[1]) / REGION)}`

/** 블록 하나에서 이 묶음이 쓰는 정점: from[k] = 블록 안의 번호 */
interface Piece {
  c: Container
  q: Part
  from: Uint32Array
  /** 합친 형상에서 이 조각의 첫 정점 */
  first: number
}

/**
 * 멀리서도 늘 그리는 묶음을 재질마다 큰 칸으로 합친다. 100m 칸 그대로면 그림자 패스까지 그리기가 5백 번 가까이 는다.
 * 위치는 실수로 바꾼다. 휴대폰 단계(device.zones.compact)는 1cm 칸의 16비트 정수로 담아 절반으로 줄인다.
 * 정점이 묶음마다 백만 개까지 되므로 블록 하나를 옮길 때마다 pace를 보고 쉰다.
 */
export const mergeGroup = async (blocks: Container[], kind: string, material: Material, center: [number, number], pace: Pace) => {
  const regions = new Map<string, { c: Container; q: Part }[]>()
  for (const c of blocks) {
    const [bx, by] = c.head.block as number[]
    const s = c.head.size as number
    const key = regionOf((bx + 0.5) * s, (by + 0.5) * s, center)
    for (const q of c.head.b_groups as Part[]) if (q.kind === kind) regions.set(key, [...(regions.get(key) ?? []), { c, q }])
  }
  const out: Mesh[] = []
  for (const parts of regions.values()) out.push(await mergeRegion(parts, kind, material, pace))
  return out
}

const mergeRegion = async (parts: { c: Container; q: Part }[], kind: string, material: Material, pace: Pace) => {
  const lo = [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.q.min[k])))
  const hi = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.q.max[k])))
  const index = new Uint32Array(parts.reduce((n, p) => n + p.q.count, 0))
  const pieces: Piece[] = []
  let n = 0
  let o = 0
  for (const { c, q } of parts) {
    if (pace.spent) await pace.rest()
    const idx = c.data.b_idx as Uint32Array
    // 블록 안의 번호 -> 합친 번호 + 1. 0은 아직 만나지 않은 정점
    const seen = new Uint32Array((c.data.b_pos as Uint16Array).length / 4)
    const from = new Uint32Array(Math.min(q.count, seen.length))
    let k = 0
    for (let i = q.start; i < q.start + q.count; i++) {
      const v = idx[i]
      if (!seen[v]) {
        from[k++] = v
        seen[v] = n + k
      }
      index[o++] = seen[v] - 1
    }
    pieces.push({ c, q, from: from.subarray(0, k), first: n })
    n += k
  }
  const coarse = device.zones.compact && Math.max(...hi.map((v, a) => v - lo[a])) < COARSE * 65000
  if (coarse) for (let a = 0; a < 3; a++) lo[a] = Math.floor(lo[a] / COARSE) * COARSE
  /** 정점 0~1에 곱하는 배율(m) */
  const span = coarse ? COARSE * 65535 : SPAN
  const position = coarse ? new Uint16Array(n * 4) : new Float32Array(n * 4)
  /** 담긴 값 1이 정점 1/unit이다. 정수로 담으면 GPU가 65535로 나눠 읽는다 */
  const unit = coarse ? 65535 : 1
  const scale = ((SPAN / 65535) * unit) / span
  const rest = { nrm: new Int8Array(n * 4), uv: new Uint16Array(n * 2), col: new Uint8Array(n * 4), par: new Uint8Array(n * 4) }
  for (const { c, from, first } of pieces) {
    if (pace.spent) await pace.rest()
    const org = originOf(c)
    const p = c.data.b_pos as Uint16Array
    const shift = [0, 1, 2].map((a) => ((org[a] - lo[a]) * unit) / span + (coarse ? 0.5 : 0))
    for (let k = 0, t = first * 4; k < from.length; k++, t += 4) {
      const v = from[k] * 4
      // 정수 배열에 넣으면 소수점 아래가 버려진다. 반 칸을 더해 두어 반올림이 된다
      position[t] = p[v] * scale + shift[0]
      position[t + 1] = p[v + 1] * scale + shift[1]
      position[t + 2] = p[v + 2] * scale + shift[2]
      position[t + 3] = coarse ? p[v + 3] : p[v + 3] / 65535
    }
    for (const [key, to] of Object.entries(rest)) copy(c.data[`b_${key}`] as Uint8Array, to as Uint8Array, key === 'uv' ? 2 : 4, from, first)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 4, coarse))
  g.setAttribute('surface', g.getAttribute('position'))
  for (const [key, a] of Object.entries(rest)) g.setAttribute(names[key], attribute(a, key === 'uv' ? 2 : 4))
  g.setIndex(new BufferAttribute(index, 1))
  g.boundingBox = new Box3(new Vector3(), new Vector3(...hi).sub(new Vector3(...lo)).divideScalar(span))
  g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere())
  const m = new Mesh(g, material)
  m.name = `zone-${kind}`
  m.position.set(lo[0], lo[1], lo[2])
  m.scale.setScalar(span)
  m.matrixAutoUpdate = false
  m.updateMatrix()
  m.receiveShadow = true
  m.renderOrder = ORDER[kind] ?? 0
  return m
}

const copy = (src: Uint8Array, out: Uint8Array, n: number, from: Uint32Array, first: number) => {
  for (let k = 0, t = first * n; k < from.length; k++) {
    const v = from[k] * n
    for (let a = 0; a < n; a++) out[t++] = src[v + a]
  }
}
