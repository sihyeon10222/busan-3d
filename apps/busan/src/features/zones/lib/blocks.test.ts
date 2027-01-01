import { BufferAttribute, MeshBasicMaterial, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { Container } from '../../../shared/lib/container'
import { Pace } from '../../../shared/lib/pace'
import { device, setDevice } from '../../../shared/lib/device'
import { groupsIn, mergeGroup } from './blocks'
import { PAD, SPAN } from './vertex'

/** 100m 블록 하나. 정점 다섯 개를 두 묶음(벽 삼각형 둘, 유리 하나)이 나눠 쓴다. */
const block = (bx: number, by: number, shade: number): Container => {
  const at = [
    [10, 0, 10],
    [20, 0, 10],
    [20, 5, 10],
    [10, 5, 10],
    [30, 5, 10],
  ]
  const origin = [bx * 100 - PAD[0], -PAD[1], -(by + 1) * 100 - PAD[2]]
  const box = { min: [bx * 100 + 10, 0, -(by + 1) * 100 + 10], max: [bx * 100 + 30, 5, -(by + 1) * 100 + 10] }
  return {
    head: {
      sections: [],
      block: [bx, by],
      size: 100,
      b_groups: [
        { kind: 'wall', start: 0, count: 6, ...box },
        { kind: 'glass', start: 6, count: 3, ...box },
      ],
    },
    data: {
      b_pos: Uint16Array.from(at.flatMap((p, i) => [...p.map((v, k) => Math.round(((v + PAD[k]) / SPAN) * 65535)), i])),
      b_nrm: new Int8Array(20).fill(-100),
      b_uv: Uint16Array.from({ length: 10 }, (_, i) => i * 1000),
      b_col: new Uint8Array(20).fill(shade),
      b_par: new Uint8Array(20).fill(shade + 1),
      b_idx: Uint32Array.from([0, 1, 2, 0, 2, 3, 1, 4, 2]),
    },
    ...({ origin } as object),
  } as unknown as Container
}

const rigged = () => new Pace(Infinity)

describe('mergeGroup', () => {
  const material = new MeshBasicMaterial() as never

  it('한 칸의 블록들을 메시 하나로 합치고 정점의 세계 좌표와 속성을 지킨다', async () => {
    const [m, ...more] = await mergeGroup([block(0, 0, 10), block(1, 0, 200)], 'glass', material, [0, 0], rigged())
    expect(more).toHaveLength(0)
    const { position, col, uv, par, normal } = m.geometry.attributes as Record<string, BufferAttribute>
    // 묶음이 쓰는 정점만 옮긴다
    expect(position.count).toBe(6)
    const index = [...m.geometry.index!.array]
    const world = index.map((i) => new Vector3(position.getX(i), position.getY(i), position.getZ(i)).multiplyScalar(SPAN).add(m.position))
    expect(world.map((p) => Math.round(p.x))).toEqual([20, 30, 20, 120, 130, 120])
    expect(world.map((p) => Math.round(p.z))).toEqual([-90, -90, -90, -90, -90, -90])
    expect(world.map((p) => Math.round(p.y))).toEqual([0, 5, 5, 0, 5, 5])
    expect(index.map((i) => col.array[i * 4])).toEqual([10, 10, 10, 200, 200, 200])
    expect(index.map((i) => par.array[i * 4 + 3])).toEqual([11, 11, 11, 201, 201, 201])
    expect(index.map((i) => uv.array[i * 2])).toEqual([2000, 8000, 4000, 2000, 8000, 4000])
    expect(normal.array[0]).toBe(-100)
    // 재질 번호(네 번째 값)는 옮기지 않은 그대로다
    expect(Math.round(m.geometry.attributes.surface.getW(index[1]) * 65535)).toBe(4)
  })

  it('500m가 넘게 떨어진 블록은 따로 묶고, 없는 묶음은 만들지 않는다', async () => {
    const blocks = [block(0, 0, 10), block(6, 0, 20)]
    expect(await mergeGroup(blocks, 'wall', material, [0, 0], rigged())).toHaveLength(2)
    expect(await mergeGroup(blocks, 'sand', material, [0, 0], rigged())).toHaveLength(0)
    expect([...groupsIn(blocks)]).toEqual(['wall', 'glass'])
  })

  it('휴대폰 단계에서는 1cm 칸의 정수로 담고 맞붙은 묶음이 같은 자리로 반올림된다', async () => {
    setDevice({ zones: { ...device.zones, compact: true } })
    const list = [block(0, 0, 10), block(3, 2, 200)]
    const [wall] = await mergeGroup(list, 'wall', material, [0, 0], rigged())
    const [glass] = await mergeGroup(list, 'glass', material, [0, 0], rigged())
    setDevice({ zones: { ...device.zones, compact: false } })
    const world = (m: typeof wall) => {
      const p = m.geometry.attributes.position
      expect(p.array).toBeInstanceOf(Uint16Array)
      return [...m.geometry.index!.array].map((i) =>
        new Vector3()
          .fromBufferAttribute(p as BufferAttribute, i)
          .multiply(m.scale)
          .add(m.position),
      )
    }
    const [w, g] = [world(wall), world(glass)]
    expect(w.map((p) => [p.x, p.y, p.z].map((v) => Math.round(v * 50) / 50))[7]).toEqual([320, 0, -290])
    // 벽과 유리가 함께 쓰는 정점(블록의 둘째)
    expect(w[1].distanceTo(g[0])).toBeLessThan(1e-3)
    expect(Math.round(glass.geometry.attributes.surface.getW(glass.geometry.index!.getX(1)) * 65535)).toBe(4)
  })
})
