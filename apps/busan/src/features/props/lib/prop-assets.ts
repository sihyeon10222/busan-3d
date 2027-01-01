import { BufferAttribute, BufferGeometry } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { loadBin } from '../../../shared/lib/loader'
import { packReach } from './board-reach'

export interface PropInfo {
  group: string
  /** 단계마다 [첫 색인, 개수] */
  lods: [number, number][]
  lo: [number, number, number]
  hi: [number, number, number]
  /** 도시 전체에 놓인 개수 */
  count: number
}

export interface PropAssets {
  info: Record<string, PropInfo>
  /** 묶음별 종류 이름. 순서가 타일 점의 종류 번호다(scripts/tiles/kinds.py) */
  kinds: Record<string, string[]>
  /** 묶음 이름. 순서가 타일 점의 묶음 번호다 */
  groups: string[]
  /** reach(m)보다 멀어지면 셰이더가 크기를 줄여 없앤다. 0이면 끝까지 그린다 */
  geometry(name: string, lod: number, reach: number): BufferGeometry
  /** 원점에서 가장 먼 모서리까지(m) */
  radius(name: string): number
}

/** 표면 속성의 네 번째 바이트에서 바위를 나타내는 비트 */
export const ROCK_BIT = 128

/** 사람의 원형. 금속성 자리에 관절 번호(10배)가 실려 온다(scripts/web/street_people.py) */
export const isPerson = (name: string) => /^(walk|stand|person|shore)_/.test(name)
/** 해수욕장의 사람(scripts/web/beach_people.py). 수영복 차림이라 밤에는 그리지 않는다 */
export const isShore = (name: string) => name.startsWith('shore_')
/** 8m 안에서만 쓰는 고운 단계가 있는 사람의 단계 수. 옛 자료는 셋이다 */
export const PERSON_LODS = 4

/** 원형 묶음 파일(protos.bin, spots.bin)을 풀어 원형마다 형상을 내주는 표로 만든다. */
export const readAssets = ({ head, data }: Container): PropAssets => {
  const info = head.protos as Record<string, PropInfo>
  const pos = data.m_pos as Float32Array
  const nrm = data.m_nrm as Int8Array
  const col = data.m_col as Uint8Array
  const srf = data.m_srf as Uint8Array
  const idx = data.m_idx as Uint16Array | Uint32Array
  const made = new Map<string, BufferGeometry>()
  const geometry = (name: string, lod: number, reach: number) => {
    const key = `${name}/${lod}/${reach}`
    const old = made.get(key)
    if (old) return old
    const [first, count] = info[name].lods[lod]
    // InstanceField는 그리는 범위(drawRange)를 옮기지 않으므로 단계마다 제 정점과 색인을 갖게 떼어 낸다
    const map = new Map<number, number>()
    const index = new Uint16Array(count)
    for (let i = 0; i < count; i++) {
      const v = idx[first + i]
      let to = map.get(v)
      if (to === undefined) map.set(v, (to = map.size))
      index[i] = to
    }
    const n = map.size
    const p = new Float32Array(n * 3)
    const q = new Int8Array(n * 4)
    const c = new Uint8Array(n * 4)
    const s = new Uint8Array(n * 4)
    const jointed = isPerson(name) && info[name].lods.length >= PERSON_LODS
    const joint = jointed ? new Uint8Array(n * 4) : null
    for (const [from, to] of map) {
      p.set(pos.subarray(from * 3, from * 3 + 3), to * 3)
      q.set(nrm.subarray(from * 4, from * 4 + 3), to * 4)
      c.set(col.subarray(from * 4, from * 4 + 4), to * 4)
      s.set(srf.subarray(from * 4, from * 4 + 3), to * 4)
      s[to * 4 + 3] = (srf[from * 4 + 3] ? ROCK_BIT : 0) + packReach(reach)
      if (joint) {
        joint[to * 4] = Math.round(srf[from * 4 + 1] / 10)
        s[to * 4 + 1] = 0
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(p, 3))
    g.setAttribute('normal', new BufferAttribute(q, 4, true))
    g.setAttribute('col', new BufferAttribute(c, 4, true))
    g.setAttribute('srf', new BufferAttribute(s, 4, true))
    if (joint) g.setAttribute('joint', new BufferAttribute(joint, 4))
    g.setIndex(new BufferAttribute(index, 1))
    made.set(key, g)
    return g
  }
  return {
    info,
    kinds: head.kinds as Record<string, string[]>,
    groups: head.groups as string[],
    geometry,
    radius: (name) => Math.hypot(...info[name].lo.map((v, i) => Math.max(Math.abs(v), Math.abs(info[name].hi[i])))),
  }
}

let shared: Promise<PropAssets> | undefined
export const loadPropAssets = () => (shared ??= loadBin('props/protos.bin').then(readAssets))
