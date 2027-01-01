import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicNodeMaterial, Raycaster, type Vector3 } from 'three/webgpu'
import { loadBin } from '../../../shared/lib/loader'
import { overGround } from './walk'

/** 건물이 이만큼(m) 넘게 앞에 있어야 가린 것으로 친다(처마와 지붕의 난간은 제 외곽선 밖으로 조금 나온다) */
const EAVES = 4

/**
 * 누른 자리의 시선이 far(m)에 닿기 전에 무엇에 가리는지: 'open' = 트였다, 'ground' = 땅, 자리 = 먼저 닿은 건물 벽의 점. 땅은 지형 격자로, 건물은 멀리서 보는 가벼운 판(far.bin)으로 본다.
 * 화면의 형상은 GPU에 올린 뒤 CPU 사본을 버리므로, 처음 누를 때 같은 파일(이미 받아 둔 것)을 다시 풀어 자리만 남긴다. 나무는 보지 않는다.
 */
export const createSight = (groundAt: (x: number, z: number) => number, origins: number[][]) => {
  let blocks: Promise<Mesh[]> | null = null
  const material = new MeshBasicNodeMaterial()
  material.side = DoubleSide
  const build = async () => {
    const far = await loadBin('campus/far.bin')
    return origins.flatMap((origin, k) => {
      const [pos, idx] = [far.data[`c${k}s_pos`], far.data[`c${k}s_idx`]]
      if (!pos || !idx) return []
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(pos.slice() as Float32Array, 3))
      g.setIndex(new BufferAttribute(idx.slice() as Uint32Array, 1))
      const mesh = new Mesh(g, material)
      mesh.position.fromArray(origin)
      mesh.updateMatrixWorld()
      return [mesh]
    })
  }
  const ray = new Raycaster()
  return async (from: Vector3, dir: Vector3, far: number): Promise<'open' | 'ground' | Vector3> => {
    if (!overGround(groundAt, from, dir, far)) return 'ground'
    try {
      ray.set(from, dir)
      ray.far = far - EAVES
      return ray.intersectObjects(await (blocks ??= build()), false)[0]?.point ?? 'open'
    } catch (e) {
      // 받지 못하면 땅만 보고 답한다
      console.error('건물의 가림을 보지 못함', e)
      blocks = null
      return 'open'
    }
  }
}
