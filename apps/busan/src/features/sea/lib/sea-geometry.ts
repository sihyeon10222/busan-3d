import { BufferAttribute, BufferGeometry } from 'three/webgpu'

/** 앞쪽(-z 둘레 120도)은 촘촘하게, 뒤쪽은 성기게 나눈 방위들 */
const angles = (front: number, back: number) => {
  const half = Math.PI / 3
  const a: number[] = []
  for (let i = 0; i < front; i++) a.push(-half + (2 * half * i) / front)
  for (let i = 0; i < back; i++) a.push(half + ((2 * Math.PI - 2 * half) * i) / back)
  return a
}

/** 안쪽 고리의 배율이 1일 때 닿는 거리(m). 그 밖은 배율과 상관없이 정해진 거리에 놓인다 */
export const NEAR_REACH = 420

/**
 * 카메라를 중심으로 도는 바다 판. 눈높이에서는 물결이 실제로 솟아야 하므로 안쪽 고리를 등비로 촘촘히 두고,
 * 카메라가 높아지면 셰이더가 안쪽 고리를 배율로 넓힌다. ring = 1이면 배율을 받는 안쪽 고리.
 * 높은 곳에서는 솟은 물결이 보이지 않으니 relief를 끈 성긴 판이면 된다.
 */
export const createSeaGeometry = (relief: boolean) => {
  const dirs = relief ? angles(220, 60) : angles(64, 32)
  const n = dirs.length
  const near: number[] = []
  for (let r = 0.7; r < NEAR_REACH; r *= relief ? (r < 90 ? 1.024 : 1.05) : 1.6) near.push(r)
  const far = [900, 1900, 4000, 8000, 16000, 32000, 64000, 128000, 260000]
  const p: number[] = [0, 0, 0, 1]
  for (const r of near) for (const a of dirs) p.push(Math.sin(a) * r, 0, -Math.cos(a) * r, 1)
  for (const r of far) for (const a of dirs) p.push(Math.sin(a) * r, 0, -Math.cos(a) * r, 0)
  const idx: number[] = []
  const rows = near.length + far.length
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + ((i + 1) % n))
  for (let k = 0; k + 1 < rows; k++) {
    const a = 1 + k * n
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      idx.push(a + i, a + n + i, a + j, a + j, a + n + i, a + n + j)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(p.filter((_, i) => i % 4 !== 3)), 3))
  g.setAttribute('ring', new BufferAttribute(new Float32Array(p.filter((_, i) => i % 4 === 3)), 1))
  g.setIndex(idx)
  return g
}
