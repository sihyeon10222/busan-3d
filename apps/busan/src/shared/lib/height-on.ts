/** 삼각형 (a, b, c) 위 (x, z)의 높이. 밖이면 null. 점은 [x, y, z] */
export const heightOn = (a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>, x: number, z: number): number | null => {
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
  if (Math.abs(d) < 1e-9) return null
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d
  return u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6 ? null : u * a[1] + v * b[1] + (1 - u - v) * c[1]
}
