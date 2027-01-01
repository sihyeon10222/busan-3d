import { BufferAttribute, InstancedBufferGeometry, Sphere, Vector3 } from 'three/webgpu'

/** 되풀이해도 같은 0~1 난수 */
const rand = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

/**
 * 한 포기: 줄기 blades개가 둥글게 모여 난다. 줄기 하나는 마디 segments개로 휘는 뾰족한 띠다.
 * position = (가로 -1~1, 뿌리에서 끝까지 0~1, 줄기 번호), blade = (뿌리의 자리 x, z, 기우는 쪽의 각, 눕는 정도).
 * 실제 모양과 자리는 정점 셰이더(grass-material.ts)가 만든다.
 */
export const tuftGeometry = (blades: number, segments: number, instances: number) => {
  const pos: number[] = []
  const blade: number[] = []
  const idx: number[] = []
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rand(b) * 1.2
    const r = Math.sqrt((b + 0.5) / blades)
    // 바깥 줄기일수록 바깥으로 더 눕는다
    const own = [Math.cos(a) * r, Math.sin(a) * r, a + (rand(b + 40) - 0.5) * 1.8, 0.12 + r * 0.5 + rand(b + 80) * 0.38]
    const base = pos.length / 3
    for (let s = 0; s < segments; s++) {
      const t = s / segments
      pos.push(-1, t, b, 1, t, b)
      blade.push(...own, ...own)
      if (s > 0) idx.push(base + s * 2 - 2, base + s * 2 - 1, base + s * 2 + 1, base + s * 2 - 2, base + s * 2 + 1, base + s * 2)
    }
    pos.push(0, 1, b)
    blade.push(...own)
    const e = base + segments * 2
    idx.push(e - 2, e - 1, e)
  }
  return field({ position: [pos, 3], blade: [blade, 4] }, idx, instances)
}

/** 속성 묶음으로 인스턴스 형상을 만든다. 자리는 셰이더가 인스턴스 번호에서 셈하므로 인스턴스 속성이 없다 */
export const field = (parts: Record<string, [number[], number]>, idx: number[], instances: number) => {
  const g = new InstancedBufferGeometry()
  for (const [name, [data, size]] of Object.entries(parts)) g.setAttribute(name, new BufferAttribute(new Float32Array(data), size))
  g.setIndex(idx)
  g.instanceCount = instances
  // 정점의 자리는 셰이더가 정한다. 반사와 그림자가 크기로 물체를 고를 때 작은 것으로 읽게 둔다
  g.boundingSphere = new Sphere(new Vector3(), 1)
  return g
}
