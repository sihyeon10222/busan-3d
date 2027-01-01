import type { InstanceBlock } from '../../../shared/scene/instance-field'

/** 구간(시작, 방위, 길이)에서 눈까지의 수평 거리(m) */
export const segmentDistance = (x: number, z: number, yaw: number, length: number, ex: number, ez: number) => {
  const dx = Math.cos(yaw)
  const dz = -Math.sin(yaw)
  const t = Math.max(0, Math.min(length, (ex - x) * dx + (ez - z) * dz))
  return Math.hypot(x + dx * t - ex, z + dz * t - ez)
}

/** 눈에서 reach(m) 안을 지날 수 있는 사람만 추린다 */
export const peopleNear = (blocks: Iterable<InstanceBlock>, eye: { x: number; y: number; z: number }, reach: number): InstanceBlock | null => {
  const hit: [InstanceBlock, number][] = []
  for (const b of blocks)
    for (let i = 0; i < b.count; i++) {
      const o = i * 4
      const length = b.scale[o]
      if (Math.abs(b.pos[o] - eye.x) > reach + length || Math.abs(b.pos[o + 2] - eye.z) > reach + length) continue
      const rise = b.scale[o + 1]
      if (eye.y < b.pos[o + 1] + Math.min(0, rise) - reach || eye.y > b.pos[o + 1] + Math.max(0, rise) + reach + 2) continue
      if (segmentDistance(b.pos[o], b.pos[o + 2], b.pos[o + 3], length, eye.x, eye.z) < reach) hit.push([b, i])
    }
  if (!hit.length) return null
  const out: InstanceBlock = {
    count: hit.length,
    proto: new Uint16Array(hit.length),
    pos: new Float32Array(hit.length * 4),
    scale: new Float32Array(hit.length * 4),
    color: new Uint8Array(hit.length * 4),
  }
  hit.forEach(([b, i], j) => {
    out.proto[j] = b.proto[i]
    out.pos.set(b.pos.subarray(i * 4, i * 4 + 4), j * 4)
    out.scale.set(b.scale.subarray(i * 4, i * 4 + 4), j * 4)
    out.color.set(b.color.subarray(i * 4, i * 4 + 4), j * 4)
  })
  return out
}
