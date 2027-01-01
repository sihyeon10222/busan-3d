import type { Container } from '../../../shared/lib/container'
import { NO_TILT } from '../../../shared/scene/instance-field'
import { OFFSET } from '../../city'
import { leafLift, placeNoise as noise, rowAngles, streetForm } from './street-form'
import { encodeTint, farIndex, tileOrigin, type TreeBlock } from './tree-block'

const TREE_GROUP = 0
const STEP = 0.02

export interface StreetTrees {
  block: TreeBlock
  /** 보도에 줄지어 선 나무의 밑동(보호판을 놓을 자리)과 줄의 방위 */
  pits: { x: number; y: number; z: number; angle: number }[]
}

/** 타일의 부품 점에서 가로수와 공원 나무만 골라 낸다. varied를 끄면 자료의 크기 그대로 세운다 */
export const streetTrees = (id: string, tile: Container, names: string[], varied = true): StreetTrees | null => {
  const pos = tile.data.p_pos as Uint16Array | undefined
  if (!pos) return null
  const rs = tile.data.p_rs as Uint16Array
  const col = tile.data.p_col as Uint8Array
  const at: number[] = []
  const o = tileOrigin(id)
  const east = (s: number) => pos[s * 4] * STEP + OFFSET.x + o.x
  const south = (s: number) => pos[s * 4 + 2] * STEP + OFFSET.z + o.z
  const forms = new Map<number, { wide: number; tall: number }>()
  for (let i = 0; i < pos.length / 4; i++) {
    if (pos[i * 4 + 3] >> 8 !== TREE_GROUP) continue
    const form = varied ? streetForm(names[pos[i * 4 + 3] & 255], east(i), south(i)) : { wide: 1, tall: 1 }
    if (!form) continue
    forms.set(i, form)
    at.push(i)
  }
  if (!at.length) return null
  const n = at.length
  const out: TreeBlock = {
    count: n,
    street: true,
    kind: new Uint16Array(n),
    far: new Uint16Array(n).fill(farIndex('street')),
    pos: new Float32Array(n * 4),
    scale: new Float32Array(n * 4),
    color: new Uint8Array(n * 4),
  }
  const pits: StreetTrees['pits'] = []
  const rows = rowAngles(at.flatMap((s) => [east(s), south(s)]))
  at.forEach((s, i) => {
    const kind = pos[s * 4 + 3] & 255
    const x = east(s)
    const z = south(s)
    const y = pos[s * 4 + 1] * STEP + OFFSET.y
    const form = forms.get(s)!
    out.kind[i] = kind
    if (!Number.isNaN(rows[i])) pits.push({ x, y, z, angle: rows[i] })
    out.pos.set([x, y, z, (rs[s * 4] / 65535) * 2 * Math.PI], i * 4)
    out.scale.set([(rs[s * 4 + 1] / 256) * form.wide, (rs[s * 4 + 3] / 256) * form.tall, (rs[s * 4 + 2] / 256) * form.wide, NO_TILT], i * 4)
    // 원본 색 곱수는 1을 넘기도 하는데 자료가 1에서 잘려 있다. 잘린 값은 자리로 정한 난수로 되살린다
    const c = [0, 1, 2].map((k) => {
      const v = col[s * 4 + k] / 255
      return v >= 0.999 ? 1 + noise(x, z, k) * 0.12 : v * v
    })
    // 10월의 은행나무는 나무마다 물든 정도가 다르다
    const turn = names[kind].startsWith('ginkgo') ? noise(x, z, 5) ** 3 : 0
    const up = varied ? leafLift(names[kind]) : 1
    out.color.set([...encodeTint(c[0] * up * (1 + turn * 0.3), c[1] * up * (1 + turn * 0.05), c[2] * up * (1 - turn * 0.25)), kind], i * 4)
  })
  return { block: out, pits }
}
