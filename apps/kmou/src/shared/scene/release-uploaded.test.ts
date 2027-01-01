import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three/webgpu'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pace } from '../lib/pace'
import { discard } from './release-uploaded'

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
