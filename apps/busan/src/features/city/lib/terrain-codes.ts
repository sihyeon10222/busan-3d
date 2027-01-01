/**
 * 지형 높이(정수)의 부호를 푼다. data는 낮은 바이트 size² 개 뒤에 높은 바이트 size² 개.
 * x = 왼쪽 칸과의 차(bake_global.py), plane = 왼쪽 + 위 - 왼쪽 위로 어림한 값과의 차에서 부호를 끝자리로 옮긴 것(tools/repack.mjs)
 */
export const decodeTerrain = (data: Uint8Array, size: number, delta: string) => {
  const n = size * size
  const out = new Uint16Array(n)
  for (let y = 0, i = 0; y < size; y++) {
    let v = 0
    for (let x = 0; x < size; x++, i++) {
      const code = data[i] | (data[n + i] << 8)
      if (delta === 'plane') {
        const guess = (x ? out[i - 1] : 0) + (y ? out[i - size] : 0) - (x && y ? out[i - size - 1] : 0)
        out[i] = guess + ((code >> 1) ^ -(code & 1))
      } else out[i] = v = v + code
    }
  }
  return out
}
