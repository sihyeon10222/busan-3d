/**
 * 그림을 GPU가 바로 읽는 4x4 블록 압축으로 바꾼다. 화소당 4바이트가 0.5바이트가 된다(불투명한 색만).
 * 받는 파일은 webp 그대로 두고 받은 기기에서 압축한다. 미리 압축해 두면 받는 양이 몇 배로 늘고, 기기마다 읽는 형식이 다르다.
 * 휴대폰은 etc2(여기서는 그 안의 ETC1 부분만 쓴다), PC는 bc1이다. 속도가 먼저라 가장 좋은 답을 찾지는 않는다.
 */
export type BlockFormat = 'etc2' | 'bc1'

export interface BlockImage {
  width: number
  height: number
  /** 밉마다의 블록. 첫째가 본래 크기다 */
  mips: Uint8Array<ArrayBuffer>[]
}

/** ETC1의 밝기 차이 표. 화소마다 +작은 값, +큰 값, -작은 값, -큰 값 가운데 하나를 더한다 */
const STEPS = [
  [2, 8],
  [5, 17],
  [9, 29],
  [13, 42],
  [18, 60],
  [24, 80],
  [33, 106],
  [47, 183],
]

/** 조각 둘(왼쪽과 오른쪽, 또는 위와 아래)에 드는 화소 번호(y * 4 + x) */
const HALVES = [
  [
    [0, 1, 4, 5, 8, 9, 12, 13],
    [2, 3, 6, 7, 10, 11, 14, 15],
  ],
  [
    [0, 1, 2, 3, 4, 5, 6, 7],
    [8, 9, 10, 11, 12, 13, 14, 15],
  ],
]

const block = new Uint8Array(48)
const pick = new Uint8Array(16)
const best = new Uint8Array(16)
/** 두 조각의 바탕색(0~255)과 그것을 담은 정수 */
const base = new Float64Array(6)
const code = new Int32Array(6)
const full = new Int32Array(6)
const bestCode = new Int32Array(6)
/** 조각의 화소마다 바탕색과의 밝기 차이 */
const away = new Float64Array(8)

const clamp = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v)

/** 조각 하나에 맞는 밝기 표를 고른다. pick에 화소마다의 번호를 적고 오차 * 8 + 표를 준다 */
const fitHalf = (cells: number[], r: number, g: number, b: number) => {
  let widest = 0
  for (let k = 0; k < 8; k++) {
    const i = cells[k] * 3
    const mean = (block[i] - r + block[i + 1] - g + block[i + 2] - b) / 3
    away[k] = mean
    widest = Math.max(widest, Math.abs(mean))
  }
  // 가장 큰 차이에 큰 값이 가까운 표와 그 둘레만 견준다. 여덟을 모두 견주는 것과 오차가 거의 같고 두 배 넘게 빠르다
  let from = 0
  while (from < 7 && STEPS[from][1] < widest) from++
  let least = Infinity
  let table = from
  for (let t = Math.max(0, from - 2); t <= Math.min(7, from + 1); t++) {
    const lo = STEPS[t][0]
    const hi = STEPS[t][1]
    const cut = (lo + hi) / 2
    let err = 0
    for (let k = 0; k < 8 && err < least; k++) {
      const i = cells[k] * 3
      const d = away[k]
      const m = d < 0 ? (d < -cut ? -hi : -lo) : d > cut ? hi : lo
      // 표의 값은 세 채널에 똑같이 더해지고 0~255에서 잘린다
      const er = block[i] - clamp(r + m, 255)
      const eg = block[i + 1] - clamp(g + m, 255)
      const eb = block[i + 2] - clamp(b + m, 255)
      err += er * er + eg * eg + eb * eb
    }
    if (err < least) {
      least = err
      table = t
    }
  }
  const cut = (STEPS[table][0] + STEPS[table][1]) / 2
  for (let k = 0; k < 8; k++) pick[cells[k]] = (away[k] < 0 ? 2 : 0) + (Math.abs(away[k]) > cut ? 1 : 0)
  return least * 8 + table
}

const etc1 = (out: Uint8Array, at: number) => {
  let least = Infinity
  let tail = 0
  let close = false
  for (let flip = 0; flip < 2; flip++) {
    for (let h = 0; h < 2; h++) {
      const cells = HALVES[flip][h]
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let k = 0; k < 8; k++) sum += block[cells[k] * 3 + c]
        base[h * 3 + c] = sum / 8
      }
    }
    // 두 바탕색이 가까우면 5비트와 그 차이로, 멀면 4비트씩 담는다
    let near = true
    for (let c = 0; c < 3; c++) {
      code[c] = Math.round((base[c] * 31) / 255)
      code[c + 3] = Math.round((base[c + 3] * 31) / 255)
      const d = code[c + 3] - code[c]
      if (d < -4 || d > 3) near = false
    }
    for (let c = 0; c < 6; c++) {
      if (!near) code[c] = Math.round((base[c] * 15) / 255)
      full[c] = near ? (code[c] << 3) | (code[c] >> 2) : code[c] * 17
    }
    const a = fitHalf(HALVES[flip][0], full[0], full[1], full[2])
    const b = fitHalf(HALVES[flip][1], full[3], full[4], full[5])
    const err = Math.floor(a / 8) + Math.floor(b / 8)
    if (err >= least) continue
    least = err
    close = near
    tail = ((a % 8) << 5) | ((b % 8) << 2) | (near ? 2 : 0) | flip
    best.set(pick)
    bestCode.set(code)
  }
  for (let c = 0; c < 3; c++) out[at + c] = close ? (bestCode[c] << 3) | ((bestCode[c + 3] - bestCode[c]) & 7) : (bestCode[c] << 4) | bestCode[c + 3]
  out[at + 3] = tail
  // 화소 번호의 윗자리와 아랫자리를 세로 차례로 늘어놓는다
  let msb = 0
  let lsb = 0
  for (let x = 0; x < 4; x++)
    for (let y = 0; y < 4; y++) {
      const v = best[y * 4 + x]
      msb |= (v >> 1) << (x * 4 + y)
      lsb |= (v & 1) << (x * 4 + y)
    }
  out[at + 4] = msb >> 8
  out[at + 5] = msb & 255
  out[at + 6] = lsb >> 8
  out[at + 7] = lsb & 255
}

const to565 = (r: number, g: number, b: number) => (Math.round((r * 31) / 255) << 11) | (Math.round((g * 63) / 255) << 5) | Math.round((b * 31) / 255)

const bc1 = (out: Uint8Array, at: number) => {
  let [mr, mg, mb] = [0, 0, 0]
  for (let i = 0; i < 48; i += 3) {
    mr += block[i]
    mg += block[i + 1]
    mb += block[i + 2]
  }
  mr /= 16
  mg /= 16
  mb /= 16
  // 색이 가장 넓게 퍼진 축(공분산의 가장 큰 고유벡터)을 몇 번 곱해 찾는다
  let [xx, xy, xz, yy, yz, zz] = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < 48; i += 3) {
    const [r, g, b] = [block[i] - mr, block[i + 1] - mg, block[i + 2] - mb]
    xx += r * r
    xy += r * g
    xz += r * b
    yy += g * g
    yz += g * b
    zz += b * b
  }
  let [ax, ay, az] = [xx + xy + xz, xy + yy + yz, xz + yz + zz]
  if (!ax && !ay && !az) [ax, ay, az] = [xx, yy, zz]
  for (let k = 0; k < 3; k++) {
    const [x, y, z] = [xx * ax + xy * ay + xz * az, xy * ax + yy * ay + yz * az, xz * ax + yz * ay + zz * az]
    const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) || 1
    ;[ax, ay, az] = [x / m, y / m, z / m]
  }
  const len = ax * ax + ay * ay + az * az || 1
  let [lo, hi] = [0, 0]
  for (let i = 0; i < 48; i += 3) {
    const t = ((block[i] - mr) * ax + (block[i + 1] - mg) * ay + (block[i + 2] - mb) * az) / len
    lo = Math.min(lo, t)
    hi = Math.max(hi, t)
  }
  // 끝점을 조금 안으로 당기면 가운데 두 색까지 고르게 쓴다
  const inset = (hi - lo) / 32
  const at2 = (t: number) => to565(clamp(mr + ax * t, 255), clamp(mg + ay * t, 255), clamp(mb + az * t, 255))
  let c0 = at2(hi - inset)
  let c1 = at2(lo + inset)
  if (c0 < c1) [c0, c1] = [c1, c0]
  const open = (c: number) => [((c >> 11) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31]
  const [p, q] = [open(c0), open(c1)]
  const [dx, dy, dz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]
  const span = dx * dx + dy * dy + dz * dz
  let bits = 0
  // 두 끝이 같으면(고른 색) 번호를 모두 0으로 둔다. c0 == c1이면 셋째 번호가 검정이라 쓰면 안 된다
  if (span)
    for (let i = 15; i >= 0; i--) {
      const t = ((block[i * 3] - p[0]) * dx + (block[i * 3 + 1] - p[1]) * dy + (block[i * 3 + 2] - p[2]) * dz) / span
      const k = t < 1 / 6 ? 0 : t < 0.5 ? 2 : t < 5 / 6 ? 3 : 1
      bits = (bits << 2) | k
    }
  out.set([c0 & 255, c0 >> 8, c1 & 255, c1 >> 8, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24], at)
}

/** 화소(RGBA)를 블록으로. 가장자리가 4로 나누어떨어지지 않으면 끝 화소를 되풀이한다. */
export const encodeBlocks = (px: ArrayLike<number>, width: number, height: number, format: BlockFormat) => {
  const [nx, ny] = [Math.ceil(width / 4), Math.ceil(height / 4)]
  const out = new Uint8Array(nx * ny * 8)
  const encode = format === 'etc2' ? etc1 : bc1
  for (let by = 0; by < ny; by++)
    for (let bx = 0; bx < nx; bx++) {
      for (let y = 0; y < 4; y++) {
        const row = Math.min(height - 1, by * 4 + y) * width
        for (let x = 0; x < 4; x++) {
          const s = (row + Math.min(width - 1, bx * 4 + x)) * 4
          const d = (y * 4 + x) * 3
          block[d] = px[s]
          block[d + 1] = px[s + 1]
          block[d + 2] = px[s + 2]
        }
      }
      encode(out, (by * nx + bx) * 8)
    }
  return out
}

/** 가로세로를 절반으로. srgb면 밝기를 제곱해 평균한다(GPU가 sRGB 그림의 밉을 만드는 것과 거의 같다). */
export const halveRgba = (px: ArrayLike<number>, width: number, height: number, srgb: boolean) => {
  const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)]
  const out = new Uint8Array(w * h * 4)
  const [sx, sy] = [width > 1 ? 1 : 0, height > 1 ? width : 0]
  for (let y = 0, o = 0; y < h; y++)
    for (let x = 0; x < w; x++, o += 4) {
      const i = (y * 2 * (height > 1 ? width : 0) + x * 2 * sx) * 4
      for (let c = 0; c < 3; c++) {
        const [a, b, d, e] = [px[i + c], px[i + sx * 4 + c], px[i + sy * 4 + c], px[i + (sx + sy) * 4 + c]]
        out[o + c] = srgb ? Math.sqrt((a * a + b * b + d * d + e * e) / 4) + 0.5 : (a + b + d + e + 2) >> 2
      }
      out[o + 3] = 255
    }
  return { px: out, width: w, height: h }
}

/** 밉까지 모두 압축한다. */
export const encodeWithMips = (px: ArrayLike<number>, width: number, height: number, format: BlockFormat, srgb: boolean): BlockImage => {
  const mips = [encodeBlocks(px, width, height, format)]
  for (let q = { px, width, height } as { px: ArrayLike<number>; width: number; height: number }; q.width > 1 || q.height > 1;) {
    q = halveRgba(q.px, q.width, q.height, srgb)
    mips.push(encodeBlocks(q.px, q.width, q.height, format))
  }
  return { width, height, mips }
}
