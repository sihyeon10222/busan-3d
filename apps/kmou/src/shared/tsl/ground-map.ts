import { DataTexture, LinearFilter, RGBAFormat, Texture, UnsignedByteType, Vector4 } from 'three/webgpu'
import { texture, uniform, vec2, type N } from './tsl'

/**
 * 카메라 둘레의 땅을 위에서 내려다본 그림 두 장. 캠퍼스가 그려지는 땅의 형상에서 만들고(features/campus/lib/ground-map.ts), 풀과 낙엽이 읽는다.
 * 자료를 따로 받지 않고 그려진 면을 그대로 옮긴 것이라, 풀의 뿌리와 색과 경계가 땅과 어긋날 일이 없다.
 */
export const groundMap = {
  /** rgb = 무늬를 뺀 땅의 색(선형), a = 높이 - at.y(m) */
  tone: texture(new Texture()),
  /** r = 땅의 갈래(COVER), g = 재질이 바뀌는 경계까지의 거리(m) / 2, b = 갓돌까지의 거리(m) / 4 */
  kind: texture(new Texture()),
  /** 그림의 가운데(x, z)와 기준 높이(y), 한 변의 역수(w). 그림이 아직 없으면 w = 0 */
  at: uniform(new Vector4(0, 0, 0, 0)),
  /** 풀이 서는 가장 먼 거리(m). 이 안의 잔디밭 바닥은 줄기 사이의 그늘로 어두워진다. 풀이 없으면 0 */
  reach: uniform(0),
  /** 풀이 땅을 얼마나 덮는지(0~1). 성긴 풀 밑을 검은 흙으로 두면 땅이 벗겨진 것처럼 보여, 덮은 만큼만 어둡게 한다 */
  thick: uniform(0),
  /** 수관이 덮은 정도(CANOPY_SPAN 네모, 1m 칸). r = 활엽수, g = 소나무, b = 은행나무. 나무 기능이 칠한다 */
  canopy: texture(new Texture()),
}

/** 땅의 갈래: 없음, 깎은 잔디, 누런 풀밭, 소나무 밑, 손대지 않은 비탈, 숲 바닥, 포장, 노면. 뒤의 둘에는 낙엽만 놓인다 */
export const COVER = { none: 0, mown: 1, field: 2, grove: 3, wild: 4, forest: 5, paved: 6, road: 7 } as const
export const COVERS = 8

/** 세계의 x, z를 그림의 자리로 */
export const groundUv = (xz: N): N => {
  const at = groundMap.at as N
  return xz.sub(vec2(at.x, at.z)).mul(at.w).add(0.5)
}

/** 수관 그림이 덮는 네모(three의 x, z)의 왼쪽 위와 한 변(m) */
export const CANOPY = { x: -600, z: -460, size: 1024 } as const
export const canopyUv = (xz: N): N => xz.sub(vec2(CANOPY.x, CANOPY.z)).div(CANOPY.size)

export type Leaf = 'broad' | 'pine' | 'ginkgo'
const CHANNEL: Record<Leaf, number> = { broad: 0, pine: 1, ginkgo: 2 }

/** 나무마다 잎이 떨어지는 둥근 자리를 그림에 더한다. trees = x, z, 반지름, 잎의 갈래 */
export const paintCanopy = (px: Uint8Array, trees: Iterable<readonly [number, number, number, Leaf]>) => {
  const n = CANOPY.size
  for (const [x, z, r, leaf] of trees) {
    const cx = x - CANOPY.x
    const cz = z - CANOPY.z
    if (cx < -r || cz < -r || cx > n + r || cz > n + r) continue
    for (let j = Math.max(0, Math.floor(cz - r)); j <= Math.min(n - 1, Math.ceil(cz + r)); j++)
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(n - 1, Math.ceil(cx + r)); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / r
        if (d >= 1) continue
        const o = (j * n + i) * 4 + CHANNEL[leaf]
        px[o] = Math.min(255, px[o] + 150 * (1 - d * d))
      }
  }
  return px
}

export const fillCanopy = (trees: Iterable<readonly [number, number, number, Leaf]>) => {
  const t = new DataTexture(paintCanopy(new Uint8Array(CANOPY.size ** 2 * 4), trees), CANOPY.size, CANOPY.size, RGBAFormat, UnsignedByteType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  groundMap.canopy.value = t
}
