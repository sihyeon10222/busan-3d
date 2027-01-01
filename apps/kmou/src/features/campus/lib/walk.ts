/** 한 층에서 걷는 데 쓰는 것(scripts/build_interiors.py가 쓴다). 자리는 건물 원점 기준의 x, z, 높이는 절대값 */
export interface LevelNav {
  /** 바닥 높이와 층고 */
  y: number
  h: number
  /** 벽 선분들: x0, z0, x1, z1 */
  walls: Float32Array
  /** 걸을 수 있는 바닥(방, 문턱, 계단참) */
  floors: { poly: number[][]; y: number }[]
  /** 계단의 비탈: a에서 y0, b에서 y1 */
  ramps: { poly: number[][]; a: number[]; b: number[]; y0: number; y1: number }[]
}

/** 한 걸음에 오를 수 있는 턱(m) */
const STEP = 0.55

export const inside = (poly: number[][], x: number, z: number) => {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit
  }
  return hit
}

/** 시선이 기둥 모양의 건물(외곽선을 y0에서 y1까지 세운 것)에 처음 닿는 거리. 닿지 않으면 null */
export const rayPrism = (ring: number[][], y0: number, y1: number, o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }) => {
  let best: number | null = null
  const take = (t: number) => {
    if (t > 0 && (best === null || t < best)) best = t
  }
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]
    const [bx, bz] = ring[(i + 1) % ring.length]
    const [ex, ez] = [bx - ax, bz - az]
    const den = d.x * ez - d.z * ex
    if (Math.abs(den) < 1e-9) continue
    const t = ((ax - o.x) * ez - (az - o.z) * ex) / den
    const u = ((ax - o.x) * d.z - (az - o.z) * d.x) / den
    const y = o.y + d.y * t
    if (u >= 0 && u <= 1 && y >= y0 && y <= y1) take(t)
  }
  if (d.y < 0 && o.y > y1) {
    const t = (y1 - o.y) / d.y
    if (inside(ring, o.x + d.x * t, o.z + d.z * t)) take(t)
  }
  return best
}

/** 이만큼(m) 앞까지의 땅은 가린 것으로 치지 않는다. 성긴 지형이 건물 터의 가장자리를 덮는 곳이 있다 */
const SKIRT = 8
/** 땅이 시선보다 이만큼(m) 높아야 가린 것으로 친다 */
const BUMP = 1.5
/** o에서 d로 본 시선이 far(m)에 닿기 전에 땅에 먼저 닿는지 */
export const overGround = (
  groundAt: (x: number, z: number) => number,
  o: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  far: number,
) => {
  for (let t = 4; t < far - SKIRT; t += 3) if (groundAt(o.x + d.x * t, o.z + d.z * t) > o.y + d.y * t + BUMP) return false
  return true
}

/** 점에서 가장 가까운 벽 선분까지의 거리(m) */
export const wallDistance = (walls: ArrayLike<number>, x: number, z: number) => {
  let best = Infinity
  for (let i = 0; i < walls.length; i += 4) {
    const [ax, az] = [walls[i], walls[i + 1]]
    const [ex, ez] = [walls[i + 2] - ax, walls[i + 3] - az]
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)))
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t))
  }
  return best
}

/** 발(feet) 아래에서 가장 높은 바닥. 한 턱 위까지는 올라선다. 디딜 바닥이 없으면 null */
export const floorAt = (levels: LevelNav[], x: number, z: number, feet: number): number | null => {
  let best: number | null = null
  const take = (y: number) => {
    if (y <= feet + STEP && (best === null || y > best)) best = y
  }
  for (const l of levels) {
    // 이 층의 바닥도 계단도 발보다 한참 위면 볼 것이 없다
    if (l.y > feet + STEP) continue
    for (const f of l.floors) if (inside(f.poly, x, z)) take(f.y)
    for (const r of l.ramps) {
      if (!inside(r.poly, x, z)) continue
      const dx = r.b[0] - r.a[0]
      const dz = r.b[1] - r.a[1]
      const t = Math.min(1, Math.max(0, ((x - r.a[0]) * dx + (z - r.a[1]) * dz) / (dx * dx + dz * dz)))
      take(r.y0 + (r.y1 - r.y0) * t)
    }
  }
  return best
}

/** a에서 b를 보는 눈길이 벽 선분에 가리는지. 벽에 걸린 것은 벽 바로 앞(끝에서 6cm)까지만 본다 */
export const hidden = (walls: ArrayLike<number>, ax: number, az: number, bx: number, bz: number) => {
  const len = Math.hypot(bx - ax, bz - az)
  if (len < 0.07) return false
  const k = 1 - 0.06 / len
  const [dx, dz] = [(bx - ax) * k, (bz - az) * k]
  for (let i = 0; i < walls.length; i += 4) {
    const [wx, wz] = [walls[i + 2] - walls[i], walls[i + 3] - walls[i + 1]]
    const den = dx * wz - dz * wx
    if (Math.abs(den) < 1e-9) continue
    const t = ((walls[i] - ax) * wz - (walls[i + 1] - az) * wx) / den
    const u = ((walls[i] - ax) * dz - (walls[i + 1] - az) * dx) / den
    if (t > 0 && t < 1 && u >= 0 && u <= 1) return true
  }
  return false
}

/** 벽에 걸린 것(x, z)의 앞(nx, nz)으로 back만큼 물러선 자리. 뒤가 벽이면(좁은 복도) 몸의 반지름 r을 남기고 멈춘다 */
export const standBack = (walls: ArrayLike<number>, x: number, z: number, nx: number, nz: number, back: number, r: number): [number, number] => {
  const near = Math.min(back, r + 0.02)
  return slide(walls, x + nx * near, z + nz * near, x + nx * back, z + nz * back, r)
}

/** 반지름 r의 원을 벽 선분 밖으로 민다. 모서리에 끼지 않게 두 번 돈다. */
export const pushOut = (walls: ArrayLike<number>, x: number, z: number, r: number): [number, number] => {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < walls.length; i += 4) {
      const ax = walls[i]
      const az = walls[i + 1]
      const ex = walls[i + 2] - ax
      const ez = walls[i + 3] - az
      const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)))
      const dx = x - (ax + ex * t)
      const dz = z - (az + ez * t)
      const d = Math.hypot(dx, dz)
      if (d >= r) continue
      if (d > 1e-5) {
        x += (dx / d) * (r - d)
        z += (dz / d) * (r - d)
      } else {
        // 선분 위에 정확히 섰으면 선분의 왼쪽으로 민다
        const n = Math.hypot(ex, ez) || 1
        x += (-ez / n) * r
        z += (ex / n) * r
      }
    }
  }
  return [x, z]
}

/**
 * 걸음(from -> to)이 벽을 넘으면 벽 앞에서 멈추고 남은 걸음은 벽을 따라 미끄러진다. 그런 뒤 몸의 반지름만큼 벽에서 뗀다.
 * 빠르게 걸으면 한 프레임의 걸음이 몸보다 길어, 끝자리만 밀어서는 벽을 건너뛴다.
 */
export const slide = (walls: ArrayLike<number>, fx: number, fz: number, x: number, z: number, r: number): [number, number] => {
  for (let pass = 0; pass < 2; pass++) {
    const dx = x - fx
    const dz = z - fz
    let first = 1
    let ex = 0
    let ez = 0
    for (let i = 0; i < walls.length; i += 4) {
      const wx = walls[i + 2] - walls[i]
      const wz = walls[i + 3] - walls[i + 1]
      const den = dx * wz - dz * wx
      if (Math.abs(den) < 1e-9) continue
      const t = ((walls[i] - fx) * wz - (walls[i + 1] - fz) * wx) / den
      const u = ((walls[i] - fx) * dz - (walls[i + 1] - fz) * dx) / den
      if (t >= 0 && t < first && u >= 0 && u <= 1) {
        first = t
        ex = wx
        ez = wz
      }
    }
    if (first === 1) break
    const len = Math.hypot(dx, dz) || 1
    const stop = Math.max(0, first - 0.02 / len)
    const px = fx + dx * stop
    const pz = fz + dz * stop
    const n = Math.hypot(ex, ez) || 1
    const along = ((x - px) * ex + (z - pz) * ez) / n
    fx = px
    fz = pz
    x = px + (ex / n) * along
    z = pz + (ez / n) * along
  }
  return pushOut(walls, x, z, r)
}
