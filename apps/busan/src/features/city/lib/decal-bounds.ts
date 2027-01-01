import { Sphere, Vector3 } from 'three/webgpu'
import { SPAN } from './tile-geometry'

/** 점들을 감싸는 공(양자화된 0~1 좌표). 화면 밖 타일의 네모를 통째로 거른다. */
export const decalBounds = (pos: Uint16Array) => {
  const lo = [65535, 65535, 65535]
  const hi = [0, 0, 0]
  for (let i = 0; i < pos.length; i += 4) {
    for (let k = 0; k < 3; k++) {
      const v = pos[i + k]
      if (v < lo[k]) lo[k] = v
      if (v > hi[k]) hi[k] = v
    }
  }
  const mid = new Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2).divideScalar(65535)
  // 네모의 크기(가장 큰 것이 6m쯤)만큼 넉넉히 둔다
  const radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 / 65535 + 8 / SPAN
  return new Sphere(mid, radius)
}
