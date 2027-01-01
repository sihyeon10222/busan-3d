import { expect, test } from 'vitest'
import { readGround } from './ground'

/** 가로 차분으로 적은 16비트 높이. 낮은 바이트를 모두 적고 높은 바이트를 적는다 */
const pack = (rows: number[][], scale: number) => {
  const d = rows.flatMap((row) => row.map((v, i) => (Math.round(v * scale) - Math.round((row[i - 1] ?? 0) * scale)) & 0xffff))
  return Uint8Array.from([...d.map((v) => v & 255), ...d.map((v) => v >> 8)])
}

test('바다보다 낮은 물가도 제 높이로 읽는다', () => {
  const rows = [
    [0, -0.2, -0.4, 1.5],
    [3, -1, 2, -0.05],
    [150.25, 0, -0.2, 7],
    [0, 0, 0, 0],
  ]
  const g = readGround(pack(rows, 20), new Uint8Array(16).fill(1), 4, 20)
  rows.flat().forEach((v, i) => expect(g.height[i]).toBeCloseTo(v, 1))
})
