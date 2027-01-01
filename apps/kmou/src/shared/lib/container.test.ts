import { describe, expect, it } from 'vitest'
import { parseContainer, type MeshoptLike } from './container'

const build = (sections: object[], body: Uint8Array, extra: object = {}, magic = 'B3D1') => {
  const head = new TextEncoder().encode(JSON.stringify({ sections, ...extra }))
  const out = new Uint8Array(8 + head.length + body.length)
  out.set(new TextEncoder().encode(magic))
  new DataView(out.buffer).setUint32(4, head.length, true)
  out.set(head, 8)
  out.set(body, 8 + head.length)
  return out
}

const none: MeshoptLike = {
  decodeVertexBuffer: () => expect.unreachable(),
  decodeIndexBuffer: () => expect.unreachable(),
}

describe('B3D1 해석', () => {
  it('구획의 형과 자리를 되살린다', () => {
    const f = new Uint8Array(new Float32Array([1.5, -2]).buffer)
    const body = new Uint8Array([7, 8, 9, 0, ...f])
    const c = parseContainer(
      build(
        [
          { name: 'a', type: 'u8', comps: 1, count: 3, off: 0, len: 3 },
          { name: 'b', type: 'f32', comps: 2, count: 1, off: 4, len: 8 },
        ],
        body,
        { origin: [1, 2] },
      ),
      none,
    )
    expect(c.data.a).toEqual(new Uint8Array([7, 8, 9]))
    expect(c.data.b).toEqual(new Float32Array([1.5, -2]))
    expect(c.head.origin).toEqual([1, 2])
  })

  it('압축된 구획은 요소 폭에 맞춰 풀게 한다', () => {
    const calls: unknown[] = []
    const fake: MeshoptLike = {
      decodeVertexBuffer: (t, n, size, src) => {
        calls.push(['v', n, size, src.length])
        t.fill(1)
      },
      decodeIndexBuffer: (_t, n, size, src) => void calls.push(['i', n, size, src.length]),
    }
    const c = parseContainer(
      build(
        [
          { name: 'pos', type: 'u16', comps: 4, count: 2, enc: 'mv', off: 0, len: 5 },
          { name: 'idx', type: 'u32', comps: 1, count: 6, enc: 'mi', off: 5, len: 3 },
        ],
        new Uint8Array(8),
      ),
      fake,
    )
    expect(calls).toEqual([
      ['v', 2, 8, 5],
      ['i', 6, 4, 3],
    ])
    expect(c.data.pos).toBeInstanceOf(Uint16Array)
    expect(c.data.pos[0]).toBe(0x0101)
    expect(c.data.idx).toHaveLength(6)
  })

  it('다른 형식은 거절한다', () => {
    expect(() => parseContainer(build([], new Uint8Array(), {}, 'GLTF'), none)).toThrow('B3D1')
  })
})
