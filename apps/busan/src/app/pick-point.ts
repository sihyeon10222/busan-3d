import { Matrix4, Vector3, type PerspectiveCamera, type Texture, type WebGPURenderer } from 'three/webgpu'

// 전역 GPUBufferUsage, GPUMapMode는 TypeScript의 DOM 타입에 없어 규격의 값을 적는다
const COPY_DST_MAP_READ = 0x8 | 0x1
const MAP_READ = 0x1

interface DepthShot {
  /** 화면 비율 좌표(0~1, 왼쪽 위 기준)의 세계 좌표. 하늘이면 null */
  at(u: number, v: number): Vector3 | null
}

/**
 * 방금 그린 화면의 깊이를 읽어 누른 자리의 세계 좌표를 얻는다. 지면 높이만 쓰면 건물을 뚫고 뒤쪽 땅이 잡힌다.
 * 깊이 그림은 부분만 복사할 수 없어(WebGPU 규격) 한 장을 통째로 읽는다. 눌렀을 때만 하므로 부담이 되지 않는다.
 */
export const readDepth = async (renderer: WebGPURenderer, camera: PerspectiveCamera, depth: Texture | null): Promise<DepthShot | null> => {
  const backend = renderer.backend as unknown as { isWebGPUBackend?: boolean; device: GPUDevice; get(t: Texture): { texture?: GPUTexture } }
  const texture = depth && backend.isWebGPUBackend ? backend.get(depth).texture : undefined
  if (!texture || texture.format !== 'depth32float' || texture.sampleCount > 1) return null
  const { width, height } = texture
  const inverse = new Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
  const stride = Math.ceil((width * 4) / 256) * 256
  const buffer = backend.device.createBuffer({ size: stride * height, usage: COPY_DST_MAP_READ })
  const encoder = backend.device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture, aspect: 'depth-only' }, { buffer, bytesPerRow: stride }, { width, height })
  backend.device.queue.submit([encoder.finish()])
  try {
    await buffer.mapAsync(MAP_READ)
    const values = new Float32Array(buffer.getMappedRange().slice(0))
    return {
      at(u, v) {
        const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)))
        const y = Math.min(height - 1, Math.max(0, Math.floor(v * height)))
        const d = values[y * (stride / 4) + x]
        // 뒤집힌 깊이라 0이 가장 먼 하늘이다
        return d > 0 ? new Vector3(u * 2 - 1, 1 - v * 2, d).applyMatrix4(inverse) : null
      },
    }
  } catch {
    return null
  } finally {
    buffer.destroy()
  }
}

/** 지면 높이만으로 시선이 땅에 닿는 점을 찾는다(깊이를 읽을 수 없는 WebGL2용). */
export const rayToGround = (from: Vector3, dir: Vector3, groundAt: (x: number, z: number) => number) => {
  let near = 0
  for (let d = 4; d < 20000; d *= 1.05) {
    const p = from.clone().addScaledVector(dir, d)
    if (p.y <= groundAt(p.x, p.z)) return from.clone().addScaledVector(dir, (near + d) / 2)
    near = d
  }
  return null
}
