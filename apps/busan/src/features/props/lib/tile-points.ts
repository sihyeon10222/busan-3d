import type { Container } from '../../../shared/lib/container'
import { NO_TILT, packTilt, type InstanceBlock } from '../../../shared/scene/instance-field'

/** scripts/web/webfmt.py의 위치 양자화 */
export const STEP = 0.02
export const BASE = [-150, -60, -1160]

export const emptyBlock = (n: number): InstanceBlock => ({
  count: n,
  proto: new Uint16Array(n),
  pos: new Float32Array(n * 4),
  scale: new Float32Array(n * 4),
  color: new Uint8Array(n * 4),
})

/**
 * 타일의 부품 점 가운데 한 묶음을 꺼낸다. pick은 (종류 번호, 배율, 세계 좌표의 자리)를 원형 번호로 바꾸고, 그리지 않을 것은 -1을 준다.
 * InstanceField.add가 칸·원형 순서로 줄을 세우므로 여기서 미리 그 순서로 놓아 정렬 비용을 없앤다.
 * 옥상은 한 타일에 3만 점까지 있어 한 번에 넣으면 화면이 멈칫한다. quarter(0~3)로 타일의 사분면 하나씩 나눠 넣는다.
 */
export const decodePoints = (
  c: Container,
  group: number,
  cell: number,
  quarter: number,
  pick: (kind: number, scale: number, x: number, y: number, z: number) => number,
): InstanceBlock | null => {
  const p = c.data.p_pos as Uint16Array | undefined
  if (!p) return null
  const rs = c.data.p_rs as Uint16Array
  const col = c.data.p_col as Uint8Array
  const tilt = c.data.p_tilt as Int8Array | undefined
  const [x0, y0] = c.head.origin as [number, number]
  const all = p.length / 4
  // 점은 묶음 번호 순서로 놓여 있다
  let from = 0
  while (from < all && p[from * 4 + 3] >> 8 < group) from++
  let to = from
  while (to < all && p[to * 4 + 3] >> 8 === group) to++
  const midX = (500 - BASE[0]) / STEP
  const midZ = (-500 - BASE[2]) / STEP
  const keys = new Float64Array(to - from)
  let n = 0
  for (let i = from; i < to; i++) {
    if ((p[i * 4] < midX ? 0 : 1) + (p[i * 4 + 2] < midZ ? 0 : 2) !== quarter) continue
    const x = p[i * 4] * STEP + BASE[0] + x0
    const z = p[i * 4 + 2] * STEP + BASE[2] - y0
    const k = pick(p[i * 4 + 3] & 255, rs[i * 4 + 1] / 256, x, p[i * 4 + 1] * STEP + BASE[1], z)
    if (k < 0) continue
    const cx = Math.floor(x / cell) + 2048
    const cz = Math.floor(z / cell) + 2048
    keys[n++] = ((cx * 4096 + cz) * 256 + k) * 65536 + (i - from)
  }
  if (!n) return null
  const order = keys.subarray(0, n).sort()
  const b = emptyBlock(n)
  for (let j = 0; j < n; j++) {
    const i = (order[j] % 65536) + from
    b.proto[j] = Math.floor(order[j] / 65536) % 256
    const o = j * 4
    const s = i * 4
    b.pos[o] = p[s] * STEP + BASE[0] + x0
    b.pos[o + 1] = p[s + 1] * STEP + BASE[1]
    b.pos[o + 2] = p[s + 2] * STEP + BASE[2] - y0
    b.pos[o + 3] = (rs[s] / 65535) * 2 * Math.PI
    // 점 자료의 배율은 Blender 축(앞뒤, 좌우, 위아래) 순서다
    b.scale[o] = rs[s + 1] / 256
    b.scale[o + 1] = rs[s + 3] / 256
    b.scale[o + 2] = rs[s + 2] / 256
    b.scale[o + 3] = tilt ? packTilt(-tilt[s], tilt[s + 1]) : NO_TILT
    b.color.set(col.subarray(s, s + 3), o)
  }
  return b
}
