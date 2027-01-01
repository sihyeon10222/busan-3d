import { Box3, BufferAttribute, BufferGeometry, Mesh, Sphere, Vector3, type Material } from 'three/webgpu'
import { OFFSET, SPAN } from './tile-geometry'

/** 판의 한 변을 나누는 칸 수. 먼 단계(d)의 지면과 같은 50m 칸이다 */
const N = 20
const SIDE = 1000
/** 네 귀가 모두 이보다 낮은 칸은 바다라 비운다(m). 지형 격자에서 바다는 꼭 0이다 */
const SEA = 0.2

/**
 * 타일의 형상이 아직 없을 때 그 자리에 까는 낮은 판의 정점. 형식은 지면 타일(g_pos, g_nrm)과 같아 먼 지면의 재질을 그대로 쓴다.
 * x, z = 타일의 남서쪽 모서리(three 세계 좌표). 땅이 없으면 null
 */
export const plateGeometry = (x: number, z: number, groundAt: (x: number, z: number) => number) => {
  const n = N + 1
  const h = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = Math.max(0, groundAt(x + (i / N) * SIDE, z - (j / N) * SIDE))
  const position = new Uint16Array(n * n * 4)
  const normal = new Int8Array(n * n * 4)
  const step = SPAN / 65535
  const up = new Vector3()
  const at = (i: number, j: number) => h[Math.min(N, Math.max(0, j)) * n + Math.min(N, Math.max(0, i))]
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 4
      position[k] = Math.round(((i / N) * SIDE - OFFSET.x) / step)
      position[k + 1] = Math.round((h[j * n + i] - OFFSET.y) / step)
      position[k + 2] = Math.round((-(j / N) * SIDE - OFFSET.z) / step)
      up.set(at(i - 1, j) - at(i + 1, j), (2 * SIDE) / N, at(i, j + 1) - at(i, j - 1)).normalize()
      normal.set([Math.round(up.x * 127), Math.round(up.y * 127), Math.round(up.z * 127)], k)
    }
  const index: number[] = []
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const [a, b, c, d] = [j * n + i, j * n + i + 1, (j + 1) * n + i, (j + 1) * n + i + 1]
      if (Math.max(h[a], h[b], h[c], h[d]) > SEA) index.push(a, b, d, a, d, c)
    }
  if (!index.length) return null
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 4, true))
  g.setAttribute('normal', new BufferAttribute(normal, 4, true))
  g.setIndex(new BufferAttribute(Uint16Array.from(index), 1))
  g.boundingBox = new Box3(
    new Vector3(0, 0, -SIDE).sub(OFFSET).divideScalar(SPAN),
    new Vector3(
      SIDE,
      h.reduce((a, b) => Math.max(a, b), 0),
      0,
    )
      .sub(OFFSET)
      .divideScalar(SPAN),
  )
  g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere())
  return g
}

export const createPlate = (t: { id: string; x: number; z: number; farLayer: number }, material: Material, groundAt: (x: number, z: number) => number) => {
  const g = plateGeometry(t.x, t.z, groundAt)
  if (!g) return null
  const m = new Mesh(g, material)
  m.name = `plate ${t.id}`
  m.scale.setScalar(SPAN)
  m.position.set(t.x + OFFSET.x, OFFSET.y, t.z + OFFSET.z)
  m.receiveShadow = true
  m.userData.layer = t.farLayer
  m.matrixAutoUpdate = false
  m.updateMatrix()
  return m
}
