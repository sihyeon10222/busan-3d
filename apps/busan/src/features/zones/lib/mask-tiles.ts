/**
 * 창틀 원형 n장(한 변 px)을 한 층에 side x side씩 깔아 층 수를 줄인다.
 * 원형이 471~875장이라, 배열 그림이 256층까지인 기기(WebGPU 기본 한도)에서는 그림이 만들어지지 않고 구역 전체가 그려지지 않는다.
 */
export const tileMasks = (data: Uint8Array, n: number, px: number, side: number) => {
  const per = side * side
  const size = px * side
  const layers = Math.ceil(n / per)
  const out = new Uint8Array(size * size * layers)
  for (let i = 0; i < n; i++) {
    const cell = i % per
    const at = Math.floor(i / per) * size * size + Math.floor(cell / side) * px * size + (cell % side) * px
    for (let y = 0; y < px; y++) out.set(data.subarray((i * px + y) * px, (i * px + y + 1) * px), at + y * size)
  }
  return { data: out, size, layers }
}

/** 장치의 배열 층 한도 안에 n장을 넣으려면 한 층의 한 변에 몇 장을 깔아야 하는지. 1이면 그대로 쌓는다 */
export const tilesPerSide = (n: number, limit: number) => Math.max(1, Math.ceil(Math.sqrt(n / limit)))
