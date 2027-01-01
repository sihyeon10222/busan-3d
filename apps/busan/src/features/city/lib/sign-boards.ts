import { Vector3 } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { movedPosition } from '../../../shared/tsl/motion'
import { packedUint } from '../../../shared/tsl/packed'
import {
  attribute,
  float,
  mix,
  modelWorldMatrix,
  normalLocal,
  normalize,
  positionLocal,
  select,
  smoothstep,
  uint,
  uniform,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { SIGN } from './sign-record'
import { SPAN } from './tile-geometry'

/**
 * 가게 앞의 입간판. 이름을 적은 면은 타일의 간판에 들어 있고 판과 다리는 거리의 물건(features/props)이라 서로 다른 거리에서 사라진다.
 * 이름만 남으면 종이가 떠 있는 것처럼 보이므로, 판을 그리는 쪽이 눈의 자리와 판이 사라지는 거리(m)를 매 프레임 적고 이름은 그것을 따른다.
 * reach가 0이면(판을 그리는 기능이 꺼져 있으면) 이름도 그리지 않는다
 */
export const signBoards = { eye: uniform(new Vector3()), reach: uniform(0) }

/** 사라지는 거리의 이만큼에서부터 밑동으로 줄어든다. 판(props/lib/prop-material.ts의 gone)과 이름이 같은 값을 쓴다 */
export const SHRINK = 0.84

/**
 * 이름 면의 크기(mm)와 판에서의 자리(scripts/tiles/tile_street.py의 letter_boards와 같은 값). 가게의 간판에는 이 크기가 없어 크기로 가려낸다.
 * foot = 면의 아래턱 높이(m), out = 바닥 높이에서 판 앞으로 나온 거리(m)와 1m 올라갈 때마다 물러나는 거리
 */
export const BOARDS = {
  a: { wide: 530, tall: 865, foot: 0.1, out: [0.287, 0.24] },
  x: { wide: 560, tall: 1560, foot: 0.2, out: [0.155, 0.16 / 1.8] },
} as const

/** 간판의 정점 하나가 입간판의 이름인지(misc 네 값의 숫자판) */
export const isBoard = (wide: number, tall: number, bits: number) =>
  (bits & 31) === SIGN.blade && Object.values(BOARDS).some((b) => b.wide === wide && b.tall === tall)

/** 입간판의 이름을 판과 함께 밑동으로 줄여 없앤다. 다른 간판의 정점은 그대로 둔다 */
export const withBoards = (): N => {
  const misc = packedUint('misc', 16).toVar()
  const like = (b: (typeof BOARDS)['a' | 'x']): N => misc.y.equal(uint(b.wide)).and(misc.z.equal(uint(b.tall)))
  const board = misc.w
    .bitAnd(uint(31))
    .equal(uint(SIGN.blade))
    .and(like(BOARDS.a).or(like(BOARDS.x)))
  const tall = like(BOARDS.x).toVar()
  const pick = (f: (b: (typeof BOARDS)['a' | 'x']) => number): N => select(tall, float(f(BOARDS.x)), float(f(BOARDS.a)))
  const at = attribute('uvw', 'vec4')
  const up = at.y.mul(pick((b) => b.tall / 1000)).add(pick((b) => b.foot))
  const ahead = normalize(vec3(normalLocal.x, 0, normalLocal.z))
  const along = vec3(ahead.z, 0, ahead.x.negate())
  const foot = positionLocal
    .sub(
      ahead
        .mul(pick((b) => b.out[0]).sub(up.mul(pick((b) => b.out[1]))))
        .add(along.mul(at.x.sub(0.5).mul(pick((b) => b.wide / 1000))))
        .add(vec3(0, up, 0))
        .div(SPAN),
    )
    .toVar()
  const reach = signBoards.reach
  const away = modelWorldMatrix.mul(vec4(foot, 1)).xyz.sub(signBoards.eye).length()
  const gone = smoothstep(reach.mul(SHRINK), reach.max(1e-3), away).max(select(reach.greaterThan(0), float(0), float(1)))
  return movedPosition(select(board, mix(positionLocal, foot, gone), positionLocal))
}

/** 타일 점의 묶음과 종류 번호(scripts/tiles/kinds.py의 misc, sign_a, sign_x). 번호는 자료에 박혀 있다 */
const PLATE = [(4 << 8) | 13, (4 << 8) | 14]

/**
 * 구역의 경계에서는 판이 구역 쪽으로 잘려 나가고 이름만 타일에 남은 것이 있다(서면 28, 남포 4면). 받을 때 그런 이름의 삼각형을 접는다.
 * 돌려주는 값은 접은 면의 수
 */
export const foldLoneNames = (c: Container) => {
  const idx = c.data.b_idx as Uint32Array | Uint16Array | undefined
  const misc = c.data.b_misc as Uint16Array | undefined
  if (!idx || !misc) return 0
  const pos = c.data.b_pos as Uint16Array
  const p = (c.data.p_pos as Uint16Array | undefined) ?? new Uint16Array(0)
  const plates: number[] = []
  for (let i = 0; i < p.length; i += 4) if (PLATE.includes(p[i + 3])) plates.push(i)
  let folded = 0
  for (const q of c.head.b_groups as { kind: number; start: number; count: number }[]) {
    if (q.kind !== 2) continue
    for (let t = q.start; t < q.start + q.count; t += 3) {
      const v = idx[t] * 4
      if (!isBoard(misc[v + 1], misc[v + 2], misc[v + 3])) continue
      // 이름 면의 모서리는 판의 가운데에서 0.45m 안, 높이는 0.1~1.9m 위다. 자리의 눈금은 둘 다 2cm
      const own = plates.some((i) => Math.hypot(p[i] - pos[v], p[i + 2] - pos[v + 2]) < 30 && Math.abs(pos[v + 1] - p[i + 1]) < 110)
      if (own) continue
      idx[t + 1] = idx[t + 2] = idx[t]
      folded += 0.5
    }
  }
  return folded
}
