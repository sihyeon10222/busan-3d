/** B3D1 형식(scripts/web/webfmt.py가 쓰고 tools/pack.mjs가 묶음)의 타입과 해석. */
export type SectionType = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'f32'

export interface Section {
  name: string
  type: SectionType
  comps: number
  count: number
  enc?: 'raw' | 'mv' | 'mi'
  off: number
  len: number
}

export type Header = { sections: Section[] } & Record<string, unknown>
export type SectionArray = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Float32Array

export interface Container {
  head: Header
  data: Record<string, SectionArray>
}

export const typeBytes: Record<SectionType, number> = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, f32: 4 }

const views = {
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  i16: Int16Array,
  u32: Uint32Array,
  f32: Float32Array,
}

export interface MeshoptLike {
  decodeVertexBuffer(target: Uint8Array, count: number, size: number, source: Uint8Array): void
  decodeIndexBuffer(target: Uint8Array, count: number, size: number, source: Uint8Array): void
}

/** 압축을 푼 바이트(gzip은 이미 풀린 상태)를 구획별 배열로 바꾼다. */
export function parseContainer(bytes: Uint8Array, meshopt: MeshoptLike): Container {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, false) !== 0x42334431) throw new Error('B3D1 형식이 아닙니다')
  const size = view.getUint32(4, true)
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + size))) as Header
  const data: Container['data'] = {}
  for (const s of head.sections) {
    const from = 8 + size + s.off
    const src = bytes.subarray(from, from + s.len)
    const stride = s.comps * typeBytes[s.type]
    const out = new Uint8Array(s.count * stride)
    if (s.enc === 'mv') meshopt.decodeVertexBuffer(out, s.count, stride, src)
    else if (s.enc === 'mi') meshopt.decodeIndexBuffer(out, s.count, stride, src)
    else out.set(src.subarray(0, out.length))
    data[s.name] = new views[s.type](out.buffer)
  }
  return { head, data }
}
