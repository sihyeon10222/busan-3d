import { inside } from './walk'

export interface SignRoom {
  id: number
  kind: string
  name: string
  poly: number[][]
}
export interface SignDoor {
  /** 경첩의 자리(문은 여기서 yaw 쪽으로 w만큼 뻗는다) */
  p: number[]
  yaw: number
  w: number
  a: number
  b: number
}

/** 번호를 매기지 않는 방: 다니는 길과 화장실, 배의 선교. 문 옆에는 번호 대신 그림 표지를 단다 */
const PLAIN = new Set(['corridor', 'lobby', 'stair', 'elev', 'wc_m', 'wc_f', 'bridge'])

/** 방마다의 번호: 층 + 그 층에서의 차례 두 자리(2층의 첫 방은 201). 실제 호실 번호가 아니다. 다니는 길과 화장실은 번호가 없다 */
export const roomNumbers = (rooms: SignRoom[], floor: number) => {
  const out = new Map<number, string>()
  let n = 0
  for (const r of rooms) if (!PLAIN.has(r.kind)) out.set(r.id, `${floor}${String(++n).padStart(2, '0')}`)
  return out
}

/** 표지 하나를 거는 자리: 벽면의 x, y(바닥), z와 벽 속을 보는 방향의 각(three의 y축 회전). room = 표지가 가리키는 방, side = 표지를 읽는 사람이 선 방 */
export interface SignSpot {
  x: number
  y: number
  z: number
  yaw: number
  room: number
  side: number
}

/** 문틀 끝에서 표지의 가운데까지(m) */
const BESIDE = 0.27
/** 표지가 차지하는 반폭(m) */
const HALF = 0.15
/** 문의 가운데 면에서 이만큼(m) 안에 있는 벽을 그 문이 난 벽으로 본다 */
const DEEP = 0.3

/** 점에서 dir 쪽으로 DEEP 안에 있는, along과 나란한 벽까지의 거리. 표지가 다 얹히지 않는 벽은 뺀다 */
const wallAt = (walls: ArrayLike<number>, x: number, z: number, along: number[], dir: number[]) => {
  let best: number | null = null
  for (let i = 0; i < walls.length; i += 4) {
    const ex = walls[i + 2] - walls[i]
    const ez = walls[i + 3] - walls[i + 1]
    const len = Math.hypot(ex, ez)
    if (len < 0.2 || Math.abs((ex * along[0] + ez * along[1]) / len) < 0.98) continue
    const rx = x - walls[i]
    const rz = z - walls[i + 1]
    const s = (rx * ex + rz * ez) / len
    if (s < HALF || s > len - HALF) continue
    const d = -(rx * dir[0] + rz * dir[1])
    // 벽은 점에서 dir 쪽으로 d만큼 앞에 있다
    if (d < 0.01 || d > DEEP) continue
    if (best === null || d < best) best = d
  }
  return best
}

/**
 * 문마다 복도 쪽 벽에 다는 표지의 자리. 손잡이 쪽 벽을 먼저 보고, 벽이 모자라면 경첩 쪽을 본다.
 * 두 짝 문은 짝마다 적혀 있어 하나만 남긴다. 복도끼리 이은 문에는 달지 않는다.
 */
export const signSpots = (rooms: SignRoom[], doors: SignDoor[], walls: ArrayLike<number>): SignSpot[] => {
  const by = new Map(rooms.map((r) => [r.id, r]))
  const halls = rooms.filter((r) => r.kind === 'corridor')
  const out: SignSpot[] = []
  for (const d of doors) {
    const pair = [by.get(d.a), by.get(d.b)]
    const hall = pair.find((r) => r?.kind === 'corridor')
    const room = pair.find((r) => r && r !== hall)
    if (!room || room.kind === 'corridor') continue
    const along = [Math.cos(d.yaw), -Math.sin(d.yaw)]
    const mid = [d.p[0] + (along[0] * d.w) / 2, d.p[2] + (along[1] * d.w) / 2]
    // 복도가 없는 문(방에서 방으로)은 먼저 적힌 방의 쪽에 단다
    const host = hall ?? pair.find((r) => r && r !== room)
    if (!host) continue
    const side = [-along[1], along[0]]
    const faces = [1, -1]
      .map((s) => [side[0] * s, side[1] * s])
      .find((n) => {
        const q = [mid[0] + n[0] * 0.45, mid[1] + n[1] * 0.45]
        return hall ? halls.some((h) => inside(h.poly, q[0], q[1])) : inside(host.poly, q[0], q[1])
      })
    if (!faces || out.some((o) => o.room === room.id && Math.hypot(o.x - mid[0], o.z - mid[1]) < 1.9)) continue
    for (const u of [d.w + BESIDE + 0.05, -BESIDE - 0.05]) {
      const x = d.p[0] + along[0] * u
      const z = d.p[2] + along[1] * u
      const deep = wallAt(walls, x, z, along, faces)
      if (deep === null) continue
      // 원형의 +x가 벽 속(faces의 반대)을 본다
      out.push({ x: x + faces[0] * deep, y: d.p[1], z: z + faces[1] * deep, yaw: Math.atan2(faces[1], -faces[0]), room: room.id, side: host.id })
      break
    }
  }
  return out
}
