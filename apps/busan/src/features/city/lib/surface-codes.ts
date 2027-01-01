/** 지면과 도로의 자료 규약 가운데 순수한 계산. 굽기 스크립트와 짝이 맞아야 하는 값들이다. */

/** 받은 그림이 층을 세로로 쌓은 제 크기(한 변 size, 층마다 세 칸)인가. 줄어든 그림을 풀면 층의 경계가 어긋난다. */
export const surfFits = (width: number, height: number, size: number, layers: number) => width === size && height === size * 3 * layers

/** 회색 한 장에 층마다 (밝기, 가로 기울기, 세로 기울기)가 쌓인 그림을 RGBA 배열로 푼다. */
export const unpackSurf = (gray: Uint8ClampedArray | Uint8Array, size: number, layers: number, stride = 4) => {
  const n = size * size
  const out = new Uint8Array(n * 4 * layers)
  for (let l = 0; l < layers; l++) {
    for (let k = 0; k < n; k++) {
      const o = (l * n + k) * 4
      out[o] = gray[(l * 3 * n + k) * stride]
      out[o + 1] = gray[((l * 3 + 1) * n + k) * stride]
      out[o + 2] = gray[((l * 3 + 2) * n + k) * stride]
      out[o + 3] = 255
    }
  }
  return out
}

/** headingVector의 숫자판(시험과 바닥 그림 인스턴스가 쓴다). */
export const headingOf = (index: number): [number, number] => [Math.cos((index * Math.PI) / 32), Math.sin((index * Math.PI) / 32)]

/** 거리 채널이 재는 범위(m). scripts/tiles/tile_ground.py의 surface_data와 같아야 한다 */
export const DATA_REACH = 4
/** 분류 번호와 부지 갈래를 한 바이트에 담는 규약(scripts/web/bake_ground.py의 data_one): 값 = 분류 + 32 x 갈래 */
export const packClass = (cls: number, lot: number) => cls + 32 * lot
export const unpackClass = (v: number) => ({ cls: v % 32, lot: Math.floor(v / 32) })
