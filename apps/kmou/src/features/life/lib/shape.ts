import { BufferAttribute, BufferGeometry } from 'three/webgpu'

type P3 = [number, number, number]
/** 색(선형)과 거칠기, 금속성 */
export interface Paint {
  color: number[]
  rough?: number
  metal?: number
  /** 정점마다 실을 여벌 값(0~1) */
  key?: number
}

/** 등대, 깃대, 둥근 창처럼 몇 안 되는 단단한 것을 모아 형상 하나로 만든다. 색은 제곱근으로 담는다(셰이더가 제곱한다) */
export class Shape {
  private pos: number[] = []
  private nrm: number[] = []
  private col: number[] = []
  private mat: number[] = []
  private idx: number[] = []

  private vertex(p: P3, n: P3, c: Paint) {
    this.pos.push(...p)
    this.nrm.push(...n)
    this.col.push(...c.color.slice(0, 3).map((v) => Math.round(Math.sqrt(v) * 255)), Math.round((c.key ?? 0) * 255))
    this.mat.push(Math.round((c.rough ?? 0.6) * 255), Math.round((c.metal ?? 0) * 255), 0, 0)
    return this.pos.length / 3 - 1
  }

  /** 네 꼭짓점의 평평한 면. 앞에서 보아 시계 반대 방향 */
  quad(a: P3, b: P3, c: P3, d: P3, paint: Paint) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]
    const n: P3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n) || 1
    const m: P3 = [n[0] / l, n[1] / l, n[2] / l]
    const i = [a, b, c, d].map((p) => this.vertex(p, m, paint))
    this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3])
  }

  box(at: P3, size: P3, paint: Paint) {
    const [x, y, z] = at
    const [a, b, c] = [size[0] / 2, size[1] / 2, size[2] / 2]
    const p = (i: number, j: number, k: number): P3 => [x + i * a, y + j * b, z + k * c]
    this.quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), paint)
    this.quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), paint)
    this.quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), paint)
    this.quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), paint)
    this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), paint)
    this.quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), paint)
  }

  /** 돌려 깎은 몸: rings = [높이, 반지름]을 아래에서 위로. 같은 높이가 이어지면 평평한 단이다. lean = 높이 1m마다 옆으로 가는 거리(x, z) */
  lathe(at: P3, rings: [number, number][], paint: Paint, n = 20, lean = [0, 0]) {
    for (let k = 0; k + 1 < rings.length; k++) {
      const [y0, r0] = rings[k]
      const [y1, r1] = rings[k + 1]
      const l = Math.hypot(y1 - y0, r0 - r1) || 1
      const base = this.pos.length / 3
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2
        const c = Math.cos(a)
        const s = Math.sin(a)
        const m: P3 = [((y1 - y0) / l) * c, (r0 - r1) / l, ((y1 - y0) / l) * s]
        this.vertex([at[0] + c * r0 + lean[0] * y0, at[1] + y0, at[2] + s * r0 + lean[1] * y0], m, paint)
        this.vertex([at[0] + c * r1 + lean[0] * y1, at[1] + y1, at[2] + s * r1 + lean[1] * y1], m, paint)
        if (i < n) this.idx.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2, base + i * 2 + 3, base + i * 2 + 2)
      }
    }
  }

  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3))
    g.setAttribute('col', new BufferAttribute(new Uint8Array(this.col), 4, true))
    g.setAttribute('mat', new BufferAttribute(new Uint8Array(this.mat), 4, true))
    // 그림은 없지만 하늘빛 노드가 uv를 찾는다. 없으면 경고가 난다
    g.setAttribute('uv', new BufferAttribute(new Float32Array((this.pos.length / 3) * 2), 2))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    g.computeBoundingBox()
    return g
  }
}
