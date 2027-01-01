import { BufferAttribute, InstancedBufferGeometry, Sphere, Vector3 } from 'three/webgpu'

/** 조각에 담는 것: 낙엽, 잔돌, 틈에서 난 잡초. 위치의 y 자리에 적는다 */
export const LITTER = { leaf: 0, stone: 1, weed: 2 } as const
/** 뿌리에서 꼭짓점까지의 어긋남을 부호 있는 8비트에 담는 눈금(m) */
export const LITTER_REACH = 0.3

/** 한 칸(2 x 2m)에 흩어진 작은 것들. position = (칸 안 자리 x, 갈래, 자리 z), offset = 뿌리에서의 어긋남 / LITTER_REACH, 넷째 = 난수 */
export const litterPatch = (count: { leaf: number; stone: number; weed: number }, random: () => number) => {
  const pos: number[] = []
  const off: number[] = []
  const idx: number[] = []
  const add = (kind: number, corners: number[][], faces: number[][]) => {
    const at = pos.length / 3
    const [x, z, own] = [random(), random(), random() * 254 - 127]
    for (const c of corners) {
      pos.push(x, kind, z)
      off.push(...c.map((v) => Math.max(-127, Math.min(127, Math.round((v / LITTER_REACH) * 127)))), own)
    }
    for (const f of faces) idx.push(...f.map((i) => i + at))
  }
  const spin = (x: number, z: number, a: number) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)]
  for (let k = 0; k < count.leaf; k++) {
    // 가운데 맥을 따라 접힌 잎 하나(삼각형 둘)
    const [a, long, wide, curl] = [random() * 6.283, 0.026 + random() * 0.022, 0.013 + random() * 0.012, 0.006 + random() * 0.016]
    const p = (x: number, y: number, z: number) => {
      const [u, w] = spin(x, z, a)
      return [u, y, w]
    }
    add(
      LITTER.leaf,
      [p(-long, 0.004, 0), p(0, curl, wide), p(long, 0.006 + curl * random(), 0), p(0, curl * 0.7, -wide)],
      [
        [0, 1, 2],
        [0, 2, 3],
      ],
    )
  }
  for (let k = 0; k < count.stone; k++) {
    const r = 0.007 + random() ** 3 * 0.03
    const a = random() * 6.283
    const ring = [0, 1, 2, 3].map((i) => {
      const [x, z] = spin(r * (0.7 + random() * 0.5), 0, a + i * 1.571)
      return [x, -0.004, z]
    })
    add(
      LITTER.stone,
      [...ring, [r * 0.2, r * 0.75, 0]],
      [
        [1, 0, 4],
        [2, 1, 4],
        [3, 2, 4],
        [0, 3, 4],
      ],
    )
  }
  for (let k = 0; k < count.weed; k++) {
    const tall = 0.05 + random() ** 2 * 0.2
    const a0 = random() * 6.283
    const corners: number[][] = []
    const faces: number[][] = []
    for (let b = 0; b < 6; b++) {
      const a = a0 + b * 1.047 + random() * 0.5
      const [lean, high, w] = [tall * (0.25 + random() * 0.45), tall * (0.55 + random() * 0.45), 0.004 + tall * 0.03]
      const [tx, tz] = spin(lean, 0, a)
      const [sx, sz] = spin(0, w, a)
      faces.push([b * 3, b * 3 + 1, b * 3 + 2])
      corners.push([-sx, -0.01, -sz], [sx, -0.01, sz], [tx, high, tz])
    }
    add(LITTER.weed, corners, faces)
  }
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('offset', new BufferAttribute(new Int8Array(off), 4, true))
  g.setIndex(idx)
  g.boundingSphere = new Sphere(new Vector3(), 1e9)
  return g
}
