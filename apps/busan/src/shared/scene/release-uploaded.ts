import { StaticDrawUsage, type BufferAttribute, type InterleavedBufferAttribute, type Mesh, type Object3D, type Texture } from 'three/webgpu'
import type { Pace } from '../lib/pace'

type Backend = { has(o: object): boolean; get(o: object): { buffer?: unknown; bufferGPU?: unknown } }

/**
 * GPU에 올라간 정점의 CPU 사본을 버린다. 도시 전체로는 수백 MB다.
 * r188은 어느 쪽에서도 onUpload를 부르지 않으므로, 버퍼가 만들어졌는지 직접 보고 비운다(WebGPU는 buffer, WebGL2는 bufferGPU에 적는다).
 * 배열의 종류는 정점 형식을 정하는 데 다시 쓰이므로 같은 종류의 빈 배열로 바꾼다.
 */
export const releaseUploaded = (renderer: { backend: unknown }, root: Object3D) => {
  const backend = renderer.backend as Backend
  let bytes = 0
  root.traverse((o) => {
    const g = (o as Mesh).isMesh ? (o as Mesh).geometry : null
    // 인스턴스 형상은 원형의 정점을 여럿이 나눠 쓴다. 하나를 버리면 GPU 버퍼도 지워져 다음에 다시 올려야 하므로 사본을 남긴다
    if (!g || (g as unknown as { isInstancedBufferGeometry?: boolean }).isInstancedBufferGeometry) return
    // 경계 상자는 정점이 있을 때 구해 둔다. 나중에 처음 구하면 빈 배열을 읽는다
    if (!g.boundingSphere) return
    for (const a of [...Object.values(g.attributes), g.index] as (BufferAttribute | InterleavedBufferAttribute | null)[]) {
      const b = a as BufferAttribute | null
      if (!b?.isBufferAttribute || b.usage !== StaticDrawUsage || !b.array.length) continue
      // get은 없는 항목을 만들어 버린다. WebGL2 쪽은 항목이 있으면 이미 올린 것으로 보고 버퍼를 만들지 않으므로 먼저 has로 묻는다
      if (!backend.has(b)) continue
      const made = backend.get(b)
      if (!made.buffer && !made.bufferGPU) continue
      bytes += b.array.byteLength
      b.array = new (b.array.constructor as Uint8ArrayConstructor)(0)
    }
  })
  return bytes
}

/** 한 번 올리면 다시 바꾸지 않는 그림의 CPU 사본을 올린 직후에 버린다. needsUpdate를 다시 켤 그림에는 쓰지 않는다. */
export const dropPixels = <T extends Texture>(t: T): T => {
  t.onUpdate = () => {
    ;(t.image as { data: unknown }).data = null
    // 블록 압축 그림은 밉마다 자료를 따로 쥔다
    for (const m of (t as unknown as { mipmaps?: { data: unknown }[] }).mipmaps ?? []) m.data = null
  }
  return t
}

/**
 * 장면에서 뗀 물체의 GPU 버퍼와 그리기 기록을 다음 프레임부터 조금씩 버린다. 수십 MB를 한꺼번에 버리면 그 프레임이 늦어진다.
 * 버릴 것은 부른 순간에 정한다. 곧이어 다른 기능이 제 물체를 root에서 떼어 가도 빠뜨리지 않는다.
 */
export const discard = async (root: Object3D, pace: Pace) => {
  const list: Object3D[] = []
  root.traverse((o) => void list.push(o))
  await pace.rest()
  for (const o of list) {
    if (pace.spent) await pace.rest()
    ;(o as Mesh).geometry?.dispose()
    // r188의 RenderObject는 형상이 아니라 물체의 dispose 사건으로만 지워진다. 없으면 이동할 때마다 약 150MB가 쌓인다
    o.dispatchEvent({ type: 'dispose' } as never)
  }
}
