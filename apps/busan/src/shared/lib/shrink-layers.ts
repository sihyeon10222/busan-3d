/** 배열 그림(RGBA)의 층마다 k x k 화소를 평균해 가로와 세로를 k로 나눈다. 묶음 파일에 든 그림은 받는 길에 줄일 수 없어 여기서 줄인다. */
export const shrinkLayers = (data: Uint8Array, width: number, height: number, layers: number, k: number) => {
  if (k <= 1) return data
  const [w, h] = [Math.floor(width / k), Math.floor(height / k)]
  const out = new Uint8Array(w * h * 4 * layers)
  for (let l = 0; l < layers; l++)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let c = 0; c < 4; c++) {
          let sum = 0
          for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) sum += data[((l * height + y * k + j) * width + x * k + i) * 4 + c]
          out[((l * h + y) * w + x) * 4 + c] = Math.round(sum / (k * k))
        }
  return out
}
