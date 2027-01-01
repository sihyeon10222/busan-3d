import type { TreeBlock } from './tree-block'

/** 칸의 크기(m) */
const CELL = 24

type Point = { x: number; y: number; z: number }

/** 보는 범위의 면들. 안쪽을 보는 법선과 거리(three의 Frustum과 같은 규약) */
export interface Planes {
  planes: { normal: Point; constant: number }[]
}

/** 나무 하나를 넉넉히 감싸는 공: 가운데의 높이와 반지름(원형의 배율 1에서, m) */
export interface Ball {
  center: number
  radius: number
}

/**
 * 모든 나무의 자리를 칸으로 나눠 두고, 눈에서 가까운 나무를 한 그루씩 고른다.
 * 칸째로 고르면(shared의 InstanceField) 맡은 거리 밖의 나무까지 정점을 다 셈한다. 형상이 무거운 가까운 단계에서는 그 몫이 그리는 몫보다 컸다(숲 눈높이에서 6ms).
 */
export class TreeList {
  pos = new Float32Array(0)
  scale = new Float32Array(0)
  color = new Uint8Array(0)
  kind = new Uint16Array(0)
  private cells = new Map<number, number[]>()

  add(b: TreeBlock) {
    const from = this.kind.length
    const join = <T extends { length: number; set(a: ArrayLike<number>, at?: number): void }>(a: T, c: ArrayLike<number>): T => {
      const out = new (a.constructor as new (n: number) => T)(a.length + c.length)
      out.set(a as unknown as ArrayLike<number>)
      out.set(c, a.length)
      return out
    }
    this.pos = join(this.pos, b.pos)
    this.scale = join(this.scale, b.scale)
    this.color = join(this.color, b.color)
    this.kind = join(this.kind, b.kind)
    for (let i = 0; i < b.count; i++) {
      const k = this.key(Math.floor(b.pos[i * 4] / CELL), Math.floor(b.pos[i * 4 + 2] / CELL))
      const c = this.cells.get(k)
      if (c) c.push(from + i)
      else this.cells.set(k, [from + i])
    }
  }

  private key(x: number, z: number) {
    return (x + 512) * 1024 + (z + 512)
  }

  /**
   * reach(m) 안의 나무마다 부른다: 번호, 눈까지의 거리(땅 위 4m에서 잰다. 셰이더의 treeDistance와 같다), 화면에 드는지.
   * slack = 다음에 다시 고를 때까지 카메라가 움직일 몫(m)
   */
  near(eye: Point, reach: number, view: Planes, balls: Ball[], slack: number, visit: (i: number, d: number, seen: boolean) => void) {
    const r = Math.ceil((reach + slack) / CELL)
    const cx = Math.floor(eye.x / CELL)
    const cz = Math.floor(eye.z / CELL)
    for (let x = cx - r; x <= cx + r; x++)
      for (let z = cz - r; z <= cz + r; z++)
        for (const i of this.cells.get(this.key(x, z)) ?? []) {
          const [px, py, pz] = [this.pos[i * 4], this.pos[i * 4 + 1], this.pos[i * 4 + 2]]
          const d = Math.hypot(px - eye.x, py + 4 - eye.y, pz - eye.z)
          if (d > reach + slack) continue
          const ball = balls[this.kind[i]]
          const size = Math.max(this.scale[i * 4], this.scale[i * 4 + 1], this.scale[i * 4 + 2])
          visit(i, d, touches(view, px, py + ball.center * this.scale[i * 4 + 1], pz, ball.radius * size + slack + d * 0.03))
        }
  }
}

/** 공이 보는 범위에 걸치는지 */
export const touches = (view: Planes, x: number, y: number, z: number, r: number) =>
  view.planes.every((p) => p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant > -r)
