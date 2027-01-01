import { BufferAttribute, InstancedBufferGeometry, Sphere, Vector3 } from 'three/webgpu'

/**
 * 한 조각의 풀잎. position = (조각 안 자리 x, 잎을 따라 0~1, 자리 z), shape = (왼쪽·오른쪽, 난수 셋).
 * joints = 잎의 마디 수(1이면 삼각형 하나). 자리와 높이는 정점 셰이더가 정한다
 */
export const bladePatch = (count: number, joints: number, random: () => number) => {
  const per = joints * 2 + 1
  const pos = new Float32Array(count * per * 3)
  const shape = new Uint8Array(count * per * 4)
  const idx: number[] = []
  // 고르게 흩어지되 줄이 보이지 않게 칸마다 하나씩 흔들어 놓는다
  const n = Math.ceil(Math.sqrt(count))
  for (let k = 0; k < count; k++) {
    const slot = Math.floor((k * n * n) / count)
    const x = ((slot % n) + random()) / n
    const z = (Math.floor(slot / n) + random()) / n
    const own = [random() * 255, random() * 255, random() * 255]
    for (let v = 0; v < per; v++) {
      const i = k * per + v
      pos.set([x, Math.floor(v / 2) / joints, z], i * 3)
      shape.set([v === per - 1 ? 128 : v % 2 ? 255 : 0, ...own], i * 4)
    }
    const o = k * per
    for (let s = 0; s < joints - 1; s++) idx.push(o + s * 2, o + s * 2 + 1, o + s * 2 + 3, o + s * 2, o + s * 2 + 3, o + s * 2 + 2)
    idx.push(o + per - 3, o + per - 2, o + per - 1)
  }
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('shape', new BufferAttribute(shape, 4, true))
  g.setIndex(idx)
  g.boundingSphere = new Sphere(new Vector3(), 1e9)
  return g
}
