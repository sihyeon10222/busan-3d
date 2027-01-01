import { BoxGeometry, DynamicDrawUsage, Group, Mesh, MeshBasicMaterial, type BufferAttribute } from 'three/webgpu'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pace } from '../lib/pace'
import { discard, releaseUploaded } from './release-uploaded'

afterEach(() => vi.unstubAllGlobals())

describe('discard', () => {
  it('부른 프레임에는 버리지 않고, 그 뒤에 떼어 간 물체까지 물체와 형상의 dispose를 모두 알린다', async () => {
    let frame: ((t: number) => void) | null = null
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => (frame = f))
    const root = new Group()
    const list = [0, 1].map(() => new Mesh(new BoxGeometry(), new MeshBasicMaterial()))
    root.add(...list)
    const heard: string[] = []
    list.forEach((m, i) => {
      m.geometry.addEventListener('dispose', () => heard.push(`형상${i}`))
      m.addEventListener('dispose' as never, () => heard.push(`물체${i}`))
    })
    const done = discard(root, new Pace(Infinity))
    root.remove(list[1])
    expect(heard).toEqual([])
    frame!(16)
    await done
    expect(heard).toEqual(['형상0', '물체0', '형상1', '물체1'])
  })
})

describe('releaseUploaded', () => {
  /** 올린 속성을 적어 두는 가짜 뒤판. WebGPU는 buffer, WebGL2는 bufferGPU라는 이름을 쓴다 */
  const backendWith = (key: 'buffer' | 'bufferGPU', uploaded: Set<object>) => {
    const asked: object[] = []
    const backend = {
      has: (o: object) => uploaded.has(o),
      get: (o: object) => {
        asked.push(o)
        return uploaded.has(o) ? { [key]: {} } : {}
      },
    }
    return { backend, asked }
  }
  const box = () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    mesh.geometry.computeBoundingSphere()
    return mesh
  }

  it.each(['buffer', 'bufferGPU'] as const)('올라간 정점만 비우고 배열의 종류는 지킨다(%s)', (key) => {
    const mesh = box()
    const g = mesh.geometry
    const position = g.getAttribute('position') as BufferAttribute
    const normal = g.getAttribute('normal') as BufferAttribute
    const size = position.array.byteLength + g.index!.array.byteLength
    const count = position.count
    const freed = releaseUploaded(backendWith(key, new Set<object>([position, g.index!])), new Group().add(mesh))
    expect(freed).toBe(size)
    expect(position.array.length).toBe(0)
    expect(position.array).toBeInstanceOf(Float32Array)
    expect(position.count).toBe(count)
    expect(g.index!.array.length).toBe(0)
    expect(normal.array.length).toBeGreaterThan(0)
  })

  it('아직 올리지 않은 속성은 뒤판에 묻지도 않는다(물으면 항목이 생겨 WebGL2가 버퍼를 만들지 않는다)', () => {
    const mesh = box()
    const position = mesh.geometry.getAttribute('position')
    const r = backendWith('bufferGPU', new Set<object>([position]))
    releaseUploaded(r, new Group().add(mesh))
    expect(r.asked).toEqual([position])
  })

  it('다시 고쳐 쓸 속성과 경계를 구하지 않은 형상은 남긴다', () => {
    const live = box()
    const position = live.geometry.getAttribute('position') as BufferAttribute
    position.setUsage(DynamicDrawUsage)
    const fresh = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    const all = new Set<object>([position, fresh.geometry.getAttribute('position')])
    releaseUploaded(backendWith('buffer', all), new Group().add(live, fresh))
    expect(position.array.length).toBeGreaterThan(0)
    expect(fresh.geometry.getAttribute('position').array.length).toBeGreaterThan(0)
  })
})
