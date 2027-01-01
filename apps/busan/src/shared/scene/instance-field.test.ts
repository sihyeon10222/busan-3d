import { BoxGeometry, MeshBasicMaterial, PerspectiveCamera } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { InstanceField, NO_TILT, type InstanceBlock } from './instance-field'

const block = (at: [number, number, number][]): InstanceBlock => ({
  count: at.length,
  proto: new Uint16Array(at.length),
  pos: Float32Array.from(at.flatMap((p) => [...p, 0])),
  scale: Float32Array.from(at.flatMap(() => [1, 1, 1, NO_TILT])),
  color: new Uint8Array(at.length * 4),
})

describe('InstanceField', () => {
  const make = (keepBehind: number) =>
    new InstanceField([{ name: 'a', lods: [{ geometry: new BoxGeometry(), until: 1000 }] }], new MeshBasicMaterial(), 100, keepBehind)
  // -z를 보는 카메라
  const camera = new PerspectiveCamera(60, 1, 0.1, 5000)
  camera.updateMatrixWorld()

  it('화면에 드는 묶음의 가까운 칸만 그린다', () => {
    const f = make(0)
    f.add(
      '앞',
      block([
        [0, 0, -300],
        [0, 0, -2500],
      ]),
    )
    f.add('뒤', block([[0, 0, 600]]))
    f.add('먼 앞', block([[0, 0, -4000]]))
    f.update(camera)
    expect(f.instances).toBe(1)
  })

  it('그림자를 위해 남기는 거리 안이면 화면 밖이라도 그린다', () => {
    const f = make(700)
    f.add(
      '뒤',
      block([
        [0, 0, 600],
        [0, 0, 1800],
      ]),
    )
    f.update(camera)
    expect(f.instances).toBe(1)
  })
})
